import fs from 'node:fs';
import path from 'node:path';

const APP_PACKAGE = 'com.familydeen.chat';
const PACKAGE_DIR_PARTS = APP_PACKAGE.split('.');

const REQUIRED_ANDROID_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.CAMERA',
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.VIBRATE',
  'android.permission.WAKE_LOCK',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION',
];

const MESSAGING_SERVICE_REMOVE_MARKER =
  '<service android:name="com.capacitorjs.plugins.pushnotifications.MessagingService" tools:node="remove" />';

const SCREEN_SECURITY_PLUGIN_JAVA = `package ${APP_PACKAGE};

import android.app.Activity;
import android.content.Context;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.reflect.Method;
import java.util.List;

@CapacitorPlugin(name = "ScreenSecurity")
public class ScreenSecurityPlugin extends Plugin {
    @PluginMethod
    public void setSecureScreen(PluginCall call) {
        Boolean secureVal = call.getBoolean("secure", true);
        final boolean secure = secureVal == null || secureVal;
        final Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                if (secure) {
                    activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                } else {
                    activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                }
            } catch (Throwable ignored) {
                // Non-fatal window flag failure
            }
            JSObject result = new JSObject();
            result.put("secure", secure);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void isFirebasePushAvailable(PluginCall call) {
        boolean configured = false;
        try {
            Context ctx = getContext();
            if (ctx != null) {
                int resId = ctx.getResources().getIdentifier(
                    "google_app_id",
                    "string",
                    ctx.getPackageName()
                );
                if (resId != 0) {
                    String googleAppId = ctx.getString(resId);
                    if (googleAppId != null && !googleAppId.trim().isEmpty()) {
                        Class<?> firebaseAppClass = Class.forName("com.google.firebase.FirebaseApp");
                        Method getAppsMethod = firebaseAppClass.getMethod("getApps", Context.class);
                        Object appsObj = getAppsMethod.invoke(null, ctx);
                        if (appsObj instanceof List<?>) {
                            configured = !((List<?>) appsObj).isEmpty();
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
            configured = false;
        }
        JSObject result = new JSObject();
        result.put("available", configured);
        call.resolve(result);
    }
}
`;

function ensureToolsNamespace(xml) {
  if (xml.includes('xmlns:tools=')) {
    return xml;
  }
  return xml.replace(
    /<manifest\b([^>]*)>/,
    '<manifest$1 xmlns:tools="http://schemas.android.com/tools">'
  );
}

function stripUnconfiguredFirebaseManifestEntries(xml) {
  let cleaned = xml;

  // Strip any <service> blocks referencing FirebaseMessagingService or MESSAGING_EVENT
  cleaned = cleaned.replace(
    /\s*<service\b[^>]*>[\s\S]*?(?:MESSAGING_EVENT|FirebaseMessagingService)[\s\S]*?<\/service>/g,
    ''
  );
  cleaned = cleaned.replace(
    /\s*<service\b[^>]*(?:FirebaseMessagingService|MessagingService)[^>]*\/>/g,
    ''
  );

  // Strip any leftover <meta-data> entries under com.google.firebase.*
  cleaned = cleaned.replace(
    /\s*<meta-data\b[^>]*android:name="com\.google\.firebase\.[^"]*"[^>]*\/>/g,
    ''
  );

  return cleaned;
}

function patchAndroidManifest(manifestPath, hasGoogleServices) {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`AndroidManifest.xml not found at ${manifestPath}`);
  }
  let xml = fs.readFileSync(manifestPath, 'utf8');

  const missingPermissions = REQUIRED_ANDROID_PERMISSIONS.filter(
    (perm) => !xml.includes(`android:name="${perm}"`)
  );

  if (missingPermissions.length > 0) {
    const permissionTags = missingPermissions
      .map((perm) => `    <uses-permission android:name="${perm}" />`)
      .join('\n');

    if (xml.includes('</manifest>')) {
      xml = xml.replace(
        '</manifest>',
        `\n    <!-- Family Deen Chat required permissions -->\n${permissionTags}\n</manifest>`
      );
    } else {
      throw new Error(
        'Could not locate closing </manifest> tag in AndroidManifest.xml'
      );
    }
  }

  if (!hasGoogleServices) {
    xml = stripUnconfiguredFirebaseManifestEntries(xml);
    xml = ensureToolsNamespace(xml);
    if (!xml.includes(MESSAGING_SERVICE_REMOVE_MARKER)) {
      if (xml.includes('</application>')) {
        xml = xml.replace(
          '</application>',
          `\n        <!-- Prevent unconfigured Firebase MessagingService crash when google-services.json is absent -->\n        ${MESSAGING_SERVICE_REMOVE_MARKER}\n    </application>`
        );
      } else {
        throw new Error(
          'Could not locate closing </application> tag in AndroidManifest.xml'
        );
      }
    }
    console.log(
      '[configure-android-native] google-services.json not found — stripped Firebase metadata/services and added MessagingService tools:node="remove".'
    );
  } else {
    xml = xml.replace(
      /\s*<!-- Prevent unconfigured Firebase MessagingService crash when google-services\.json is absent -->/g,
      ''
    );
    xml = xml.replace(
      /\s*<service android:name="com\.capacitorjs\.plugins\.pushnotifications\.MessagingService" tools:node="remove" \/>/g,
      ''
    );
    console.log(
      '[configure-android-native] google-services.json detected — Firebase MessagingService enabled.'
    );
  }

  fs.writeFileSync(manifestPath, xml, 'utf8');
  console.log(
    `[configure-android-native] Verified ${REQUIRED_ANDROID_PERMISSIONS.length} permissions in AndroidManifest.xml (added ${missingPermissions.length}).`
  );
}

function findMainActivityFile(javaRootDir) {
  const expectedJava = path.join(
    javaRootDir,
    ...PACKAGE_DIR_PARTS,
    'MainActivity.java'
  );
  if (fs.existsSync(expectedJava)) return expectedJava;

  const expectedKt = path.join(
    javaRootDir,
    ...PACKAGE_DIR_PARTS,
    'MainActivity.kt'
  );
  if (fs.existsSync(expectedKt)) return expectedKt;

  // Fallback walk in case package folder differs
  const stack = [javaRootDir];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || !fs.existsSync(current)) continue;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (
        entry.name === 'MainActivity.java' ||
        entry.name === 'MainActivity.kt'
      ) {
        return fullPath;
      }
    }
  }
  return null;
}

function patchAndroidNativeClasses(androidAppDir) {
  const javaRootDir = path.join(androidAppDir, 'src', 'main', 'java');
  const targetPkgDir = path.join(javaRootDir, ...PACKAGE_DIR_PARTS);
  fs.mkdirSync(targetPkgDir, { recursive: true });

  const pluginPath = path.join(targetPkgDir, 'ScreenSecurityPlugin.java');
  fs.writeFileSync(pluginPath, SCREEN_SECURITY_PLUGIN_JAVA, 'utf8');
  console.log(`[configure-android-native] Wrote ${pluginPath}`);

  const mainActivityPath = findMainActivityFile(javaRootDir);
  if (!mainActivityPath) {
    throw new Error(`MainActivity not found under ${javaRootDir}`);
  }

  if (mainActivityPath.endsWith('.kt')) {
    const mainKotlin = `package ${APP_PACKAGE}

import android.os.Bundle
import android.view.WindowManager
import androidx.activity.EdgeToEdge
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(ScreenSecurityPlugin::class.java)
        super.onCreate(savedInstanceState)
        try {
            EdgeToEdge.enable(this)
        } catch (_: Throwable) {
        }
        try {
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } catch (_: Throwable) {
        }
    }
}
`;
    fs.writeFileSync(mainActivityPath, mainKotlin, 'utf8');
  } else {
    const mainJava = `package ${APP_PACKAGE};

import android.os.Bundle;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ScreenSecurityPlugin.class);
        super.onCreate(savedInstanceState);
        try {
            EdgeToEdge.enable(this);
        } catch (Throwable ignored) {
        }
        try {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        } catch (Throwable ignored) {
        }
    }
}
`;
    fs.writeFileSync(mainActivityPath, mainJava, 'utf8');
  }

  console.log(
    `[configure-android-native] Patched ${mainActivityPath} with ScreenSecurityPlugin + default FLAG_SECURE.`
  );
}

function main() {
  const repoRoot = process.cwd();
  const androidAppDir = path.join(repoRoot, 'android', 'app');
  if (!fs.existsSync(androidAppDir)) {
    throw new Error(
      `android/app directory not found at ${androidAppDir}. Run "npx cap add android" first.`
    );
  }

  const rootGoogleServices = path.join(repoRoot, 'google-services.json');
  const androidGoogleServices = path.join(androidAppDir, 'google-services.json');
  if (!fs.existsSync(androidGoogleServices) && fs.existsSync(rootGoogleServices)) {
    fs.copyFileSync(rootGoogleServices, androidGoogleServices);
    console.log(
      '[configure-android-native] Copied root google-services.json to android/app/google-services.json.'
    );
  }

  const hasGoogleServices = fs.existsSync(androidGoogleServices);

  patchAndroidManifest(
    path.join(androidAppDir, 'src', 'main', 'AndroidManifest.xml'),
    hasGoogleServices
  );
  patchAndroidNativeClasses(androidAppDir);
}

main();
