import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  Crown,
  HardDrive,
  HelpCircle,
  Lock,
  MessageSquareLock,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';

export type AppGuideLanguage = 'hinglish' | 'en';

interface AppGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenQuran?: () => void;
  onOpenSettings?: () => void;
  onOpenSafetyShield?: () => void;
}

const GUIDE_LANG_STORAGE_KEY = 'fdc_app_guide_lang_v1';

interface GuideSectionItem {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  accentBg: string;
  accentIconColor: string;
  borderColor: string;
  icon: React.ComponentType<{ className?: string }>;
  steps: { heading: string; detail: string }[];
  actionLabel?: string;
  actionKey?: 'quran' | 'settings' | 'safety';
}

const HINGLISH_SECTIONS: GuideSectionItem[] = [
  {
    id: 'private-chat',
    number: '01',
    title: 'Private Chat, Watermarked Media & Protected Calls',
    subtitle: 'सुरक्षित बातचीत, फोटो प्राइवेसी और वीडियो कॉल',
    accentBg: 'bg-[#F2F6F3]',
    accentIconColor: 'text-[#15803D]',
    borderColor: 'border-[#E2EBE4]',
    icon: MessageSquareLock,
    steps: [
      {
        heading: 'Connect aur Chat shuru karein',
        detail:
          'Home screen ke Connect tab se kisi verified family member ko request bhejein. Accept hote hi aapki 1-to-1 chat My Chats mein aa jaati hai.',
      },
      {
        heading: 'Disappearing & Watermarked Photos',
        detail:
          'Media bhejte waqt disappearing timer chunein. Har photo par receiver ke naam ka watermark hota hai aur long-press / screenshot bachav active rehta hai.',
      },
      {
        heading: 'Video Call mein Back dabane par Minimize',
        detail:
          'Voice ya Video call ke dauran mobile Back button dabane par call kategi nahi — woh chhoti window mein minimize ho jaayegi taaki aap chat dekh sakein.',
      },
    ],
  },
  {
    id: 'al-quran',
    number: '02',
    title: 'Al-Quran (Arabic + Hindi Audio & Hifz Loop)',
    subtitle: 'क़ुरआन तिलावत, हिंदी तर्जुमा और हिफ़्ज़ मोड',
    accentBg: 'bg-emerald-50',
    accentIconColor: 'text-[#15803D]',
    borderColor: 'border-[#15803D]/25',
    icon: BookOpen,
    steps: [
      {
        heading: 'Both (AR + HI) MP3-Style Player',
        detail:
          'Reader kholkar Both (AR + HI) chunein — pehle Arabic tilawat chalegi, 2.5 second ke sukoon bhare pause ke baad Hindi tarjuma audio chalega aur agali Ayah apne aap aage badhegi.',
      },
      {
        heading: 'Loop: Ayah (Hifz / Yaad karne ke liye)',
        detail:
          'Loop button dabakar Loop: Ayah set karein taaki ek hi Ayah lagataar repeat hoti rahe, ya Loop: Surah se poori Surah dubara suniye.',
      },
      {
        heading: 'Offline Surah Save & Lock-Screen Play',
        detail:
          'Kisi bhi Surah ko Save Offline karein (0 server storage) aur phone ki screen lock karke bhi lock-screen controls se tilawat jaari rakhein.',
      },
    ],
    actionLabel: 'Open Al-Quran Reader',
    actionKey: 'quran',
  },
  {
    id: 'ai-sos',
    number: '03',
    title: 'AI SOS Emergency & Nearest Hospital/Police Dispatch',
    subtitle: 'आपातकालीन मदद, AI ट्राएज और नज़दीकी अस्पताल/पुलिस',
    accentBg: 'bg-red-50',
    accentIconColor: 'text-red-600',
    borderColor: 'border-red-200',
    icon: ShieldAlert,
    steps: [
      {
        heading: 'Live GPS, Photo aur Siren Alert',
        detail:
          'Profile Menu se SOS Emergency kholkar confirm karein. Aapka live GPS (har 5 min update), voice note aur photo Super Admin aur Trusted Contacts par tez siren bajata hai.',
      },
      {
        heading: 'AI Urgency Triage & Exact Street Address',
        detail:
          'AI incident ki gambhirta (Critical / High / Medium) aur 2-line summary banata hai aur coordinates ke upar exact gali/mohalle ka address dikhata hai.',
      },
      {
        heading: '112 / 108 / 100 Dial & WhatsApp Dispatch',
        detail:
          '5 km ke andar ke Hospitals aur Police Stations ke Google Maps directions, direct 112 / 108 / 100 call buttons aur 1-tap WhatsApp Dispatch share turant milta hai.',
      },
    ],
    actionLabel: 'Manage Trusted SOS Contacts',
    actionKey: 'settings',
  },
  {
    id: 'zero-storage-backup',
    number: '04',
    title: '0 KB Server Storage & Encrypted .fdcbackup',
    subtitle: 'ज़ीरो सर्वर स्टोरेज और एन्क्रिप्टेड चैट बैकअप',
    accentBg: 'bg-amber-50',
    accentIconColor: 'text-amber-700',
    borderColor: 'border-amber-200',
    icon: HardDrive,
    steps: [
      {
        heading: '30-Day Cloud Cleanup & Local Cache',
        detail:
          'Regular chat media server par jama nahi rehta — 30 din baad cloud se saaf ho jaata hai jabki zaroori media aapke phone ke local encrypted cache mein rehta hai.',
      },
      {
        heading: 'Encrypted .fdcbackup Export',
        detail:
          'Apni poori chat history ko password-locked .fdcbackup file mein export karke phone mein save karein ya seedha apne Google Drive par upload karein.',
      },
      {
        heading: 'Naye Phone par Aasaan Restore',
        detail:
          'Phone badalne par apni .fdcbackup file aur backup password daalkar apni purani family chats bina server storage ke wapas paayein.',
      },
    ],
  },
  {
    id: 'safety-shield',
    number: '05',
    title: 'Family Safety Shield & 5s Live Verification',
    subtitle: 'परिवार सुरक्षा शील्ड और 5-सेकंड लाइव वेरिफिकेशन',
    accentBg: 'bg-[#F2F6F3]',
    accentIconColor: 'text-[#14532D]',
    borderColor: 'border-[#E2EBE4]',
    icon: ShieldCheck,
    steps: [
      {
        heading: 'Admin Approval & 5s Live Selfie Video',
        detail:
          'Har naye member ko 5-second live video verification aur Super Admin ki manzoori ke baad hi entry milti hai, taaki circle 100% private rahe.',
      },
      {
        heading: 'AI Safety Screening',
        detail:
          'Bheje jaane wale photos par automatic AI safety jaanch hoti hai taaki family chats hamesha paak aur mehfooz rahein.',
      },
      {
        heading: 'Device Trust & Privacy Controls',
        detail:
          'Naye device se login par extra verification hota hai. Safety Shield kholkar aap kabhi bhi apni verification aur privacy details dekh sakte hain.',
      },
    ],
    actionLabel: 'Open Safety Shield',
    actionKey: 'safety',
  },
];

const ENGLISH_SECTIONS: GuideSectionItem[] = [
  {
    id: 'private-chat',
    number: '01',
    title: 'Private Chat, Watermarked Media & Protected Calls',
    subtitle: 'Encrypted family messaging, media protection & floating calls',
    accentBg: 'bg-[#F2F6F3]',
    accentIconColor: 'text-[#15803D]',
    borderColor: 'border-[#E2EBE4]',
    icon: MessageSquareLock,
    steps: [
      {
        heading: 'Connect & Message Safely',
        detail:
          'Send a connection request from the Connect tab to any verified family member. Once accepted, your private 1-to-1 conversation opens in My Chats.',
      },
      {
        heading: 'Disappearing & Watermarked Media',
        detail:
          'Set optional disappearing timers on photos and videos. Shared images display a receiver watermark with long-press and capture deterrence.',
      },
      {
        heading: 'Minimize Calls on Mobile Back',
        detail:
          'Pressing mobile Back during an active voice or video call minimizes it into a floating picture-in-picture bar instead of disconnecting.',
      },
    ],
  },
  {
    id: 'al-quran',
    number: '02',
    title: 'Al-Quran (Arabic + Hindi Audio & Hifz Loop)',
    subtitle: 'Continuous recitation, Hindi translation & offline memorization',
    accentBg: 'bg-emerald-50',
    accentIconColor: 'text-[#15803D]',
    borderColor: 'border-[#15803D]/25',
    icon: BookOpen,
    steps: [
      {
        heading: 'Both (AR + HI) Continuous Player',
        detail:
          'Choose Both (AR + HI) to listen to Arabic recitation followed by a calm 2.5-second pause and Hindi audio translation, auto-advancing Ayah by Ayah.',
      },
      {
        heading: 'Hifz Memorization Loop',
        detail:
          'Tap the Loop control to switch between Loop: Ayah (repeats the current verse for memorization) and Loop: Surah (repeats the full Surah).',
      },
      {
        heading: 'Offline Surah Cache & Lock-Screen Play',
        detail:
          'Save Surahs locally inside your browser for offline playback and keep recitation running smoothly even when your phone screen is locked.',
      },
    ],
    actionLabel: 'Open Al-Quran Reader',
    actionKey: 'quran',
  },
  {
    id: 'ai-sos',
    number: '03',
    title: 'AI SOS Emergency & Nearest Hospital/Police Dispatch',
    subtitle: 'Live GPS siren alerts, AI urgency triage & local helplines',
    accentBg: 'bg-red-50',
    accentIconColor: 'text-red-600',
    borderColor: 'border-red-200',
    icon: ShieldAlert,
    steps: [
      {
        heading: 'Instant SOS Siren & Live GPS',
        detail:
          'Open SOS Emergency from the Profile Menu and confirm. Your live GPS (auto-updating every 5 minutes), voice note, and photo sound an emergency siren for Trusted Contacts and Super Admin.',
      },
      {
        heading: 'AI Triage & Street-Level Address',
        detail:
          'AI classifies urgency (Critical, High, or Medium) with a clear 2-line responder summary, while street/locality details appear right above coordinates.',
      },
      {
        heading: '112 / 108 / 100 & WhatsApp Dispatch',
        detail:
          'View nearest Hospitals and Police Stations within 5 km with Google Maps directions, one-tap India helpline buttons (112, 108, 100), and 1-tap WhatsApp dispatch sharing.',
      },
    ],
    actionLabel: 'Manage Trusted SOS Contacts',
    actionKey: 'settings',
  },
  {
    id: 'zero-storage-backup',
    number: '04',
    title: '0 KB Server Storage & Encrypted .fdcbackup',
    subtitle: 'Local-first caching & password-encrypted portable backups',
    accentBg: 'bg-amber-50',
    accentIconColor: 'text-amber-700',
    borderColor: 'border-amber-200',
    icon: HardDrive,
    steps: [
      {
        heading: 'Auto-Cleanup & Local Media Cache',
        detail:
          'Regular chat media automatically clears from cloud storage after 30 days while cached encrypted copies stay fast and accessible on your own device.',
      },
      {
        heading: 'Export Encrypted .fdcbackup',
        detail:
          'Bundle your chats into a password-protected .fdcbackup file to save directly on your phone or upload privately to your Google Drive.',
      },
      {
        heading: 'Restore on Any Device',
        detail:
          'When switching phones, import your .fdcbackup file and enter your passphrase to restore your family conversations securely.',
      },
    ],
  },
  {
    id: 'safety-shield',
    number: '05',
    title: 'Family Safety Shield & 5s Live Verification',
    subtitle: 'Admin-approved circle, AI photo safety & device trust',
    accentBg: 'bg-[#F2F6F3]',
    accentIconColor: 'text-[#14532D]',
    borderColor: 'border-[#E2EBE4]',
    icon: ShieldCheck,
    steps: [
      {
        heading: '5-Second Live Video Verification',
        detail:
          'Every new account passes a 5-second live verification check and Super Admin approval before accessing family chats—keeping outsiders out.',
      },
      {
        heading: 'Automated AI Safety Screening',
        detail:
          'Shared media undergoes automated safety screening to keep every conversation respectful and family-friendly.',
      },
      {
        heading: 'New-Device Protection',
        detail:
          'Unrecognized device logins require quick verification, and Safety Shield lets you inspect your verification and privacy status anytime.',
      },
    ],
    actionLabel: 'Open Safety Shield',
    actionKey: 'safety',
  },
];

const UPCOMING_PREMIUM_FEATURES = {
  hinglish: [
    {
      title: 'Ad-Free Supporter Pass',
      desc: 'App ko support karne ke liye shukriya pass aur custom supporter badge',
      icon: Crown,
    },
    {
      title: 'Multi-Device Sync',
      desc: 'Phone aur tablet dono par ek saath encrypted chat aur Quran progress',
      icon: Smartphone,
    },
    {
      title: 'Extended Family Majlis Calls',
      desc: 'Poore parivar ke saath bade group video aur audio Majlis calls',
      icon: Users,
    },
    {
      title: 'Smart Deen Reminders',
      desc: 'Namaz, Jumu’ah aur rozana Dua / Surah kahf ke narm reminders',
      icon: Sparkles,
    },
  ],
  en: [
    {
      title: 'Ad-Free Supporter Pass',
      desc: 'Optional family supporter tier with a quiet badge of appreciation',
      icon: Crown,
    },
    {
      title: 'Multi-Device Sync',
      desc: 'Seamless encrypted sync across your primary phone and family tablet',
      icon: Smartphone,
    },
    {
      title: 'Extended Family Majlis Calls',
      desc: 'Multi-member family group audio and video Majlis gatherings',
      icon: Users,
    },
    {
      title: 'Smart Deen Reminders',
      desc: 'Gentle prayer time, Jumu’ah, and daily Quran/Dua reminders',
      icon: Sparkles,
    },
  ],
};

export const AppGuideModal: React.FC<AppGuideModalProps> = ({
  isOpen,
  onClose,
  onOpenQuran,
  onOpenSettings,
  onOpenSafetyShield,
}) => {
  const [language, setLanguage] = useState<AppGuideLanguage>(() => {
    try {
      const saved = window.localStorage.getItem(GUIDE_LANG_STORAGE_KEY);
      return saved === 'en' ? 'en' : 'hinglish';
    } catch {
      return 'hinglish';
    }
  });

  useBackHandler(isOpen, onClose, 28);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleSelectLanguage = (lang: AppGuideLanguage) => {
    setLanguage(lang);
    try {
      window.localStorage.setItem(GUIDE_LANG_STORAGE_KEY, lang);
    } catch {
      // ignore storage errors
    }
  };

  if (!isOpen) return null;

  const sections =
    language === 'hinglish' ? HINGLISH_SECTIONS : ENGLISH_SECTIONS;
  const upcomingItems = UPCOMING_PREMIUM_FEATURES[language];

  const handleTriggerAction = (
    actionKey?: 'quran' | 'settings' | 'safety'
  ) => {
    if (!actionKey) return;
    if (actionKey === 'quran' && onOpenQuran) {
      onOpenQuran();
    } else if (actionKey === 'settings' && onOpenSettings) {
      onOpenSettings();
    } else if (actionKey === 'safety' && onOpenSafetyShield) {
      onOpenSafetyShield();
    } else {
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="How to Use and App Guide"
      onClick={onClose}
      className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 pt-safe-header sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-[#FAFBF9] rounded-t-3xl sm:rounded-3xl border border-[#E2EBE4] shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden"
      >
        <div className="sm:hidden w-10 h-1.5 bg-[#D4E2D7] rounded-full mx-auto mt-3 shrink-0" />

        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EBE4] bg-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#15803D] text-white flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif text-base sm:text-lg font-semibold text-[#0F2419] truncate">
                {language === 'hinglish'
                  ? 'App Kaise Use Karein · Guide'
                  : 'How to Use & App Guide'}
              </h2>
              <p className="text-xs text-[#4A6355] truncate">
                {language === 'hinglish'
                  ? 'Family elders aur sabhi members ke liye aasaan step-by-step madad'
                  : 'Step-by-step family walkthrough · Zero server bloat'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close App Guide"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4A6355] hover:bg-[#F2F6F3] shrink-0 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Language Toggle Bar */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-[#E2EBE4] bg-white/90 flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs font-medium text-[#4A6355]">
            {language === 'hinglish' ? 'Bhasha Chunein' : 'Guide Language'}
          </span>
          <div
            role="tablist"
            aria-label="Guide Language Switcher"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F2F6F3] border border-[#E2EBE4]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={language === 'hinglish'}
              onClick={() => handleSelectLanguage('hinglish')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                language === 'hinglish'
                  ? 'bg-[#15803D] text-white shadow-2xs'
                  : 'text-[#4A6355] hover:text-[#0F2419]'
              }`}
            >
              Hinglish / हिंदी
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={language === 'en'}
              onClick={() => handleSelectLanguage('en')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                language === 'en'
                  ? 'bg-[#15803D] text-white shadow-2xs'
                  : 'text-[#4A6355] hover:text-[#0F2419]'
              }`}
            >
              English
            </button>
          </div>
        </div>

        {/* Scrollable Step-by-Step Guide Cards */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {sections.map((section) => {
            const Icon = section.icon;
            const canLaunchAction =
              (section.actionKey === 'quran' && Boolean(onOpenQuran)) ||
              (section.actionKey === 'settings' && Boolean(onOpenSettings)) ||
              (section.actionKey === 'safety' && Boolean(onOpenSafetyShield));

            return (
              <section
                key={section.id}
                className={`rounded-2xl border ${section.borderColor} bg-white p-4 space-y-3.5`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl ${section.accentBg} ${section.accentIconColor} flex items-center justify-center shrink-0`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#4A6355]">
                      <span>{section.number}.</span>
                      <span className="truncate font-sans">
                        {section.subtitle}
                      </span>
                    </div>
                    <h3 className="font-serif text-sm sm:text-base font-semibold text-[#0F2419] leading-snug mt-0.5">
                      {section.title}
                    </h3>
                  </div>
                </div>

                <ol className="space-y-2.5 border-t border-[#E2EBE4]/80 pt-3">
                  {section.steps.map((step, idx) => (
                    <li
                      key={step.heading}
                      className="flex items-start gap-2.5 text-xs sm:text-[13px] leading-relaxed"
                    >
                      <span className="w-5 h-5 rounded-md bg-[#F2F6F3] text-[#14532D] font-mono text-[11px] font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-[#0F2419]">
                          {step.heading}
                        </p>
                        <p className="text-[#4A6355] mt-0.5">{step.detail}</p>
                      </div>
                    </li>
                  ))}
                </ol>

                {canLaunchAction && section.actionLabel && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => handleTriggerAction(section.actionKey)}
                      className="min-h-[42px] w-full sm:w-auto px-4 py-2 rounded-xl bg-[#F2F6F3] hover:bg-[#E7F0EA] text-[#14532D] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <span>{section.actionLabel}</span>
                      <ChevronRight className="w-4 h-4 shrink-0" />
                    </button>
                  </div>
                )}
              </section>
            );
          })}

          {/* Emerald-and-Gold "Premium · Coming Soon" Banner */}
          <section
            aria-label="Premium Features Coming Soon"
            className="rounded-2xl border border-[#B48327]/50 bg-gradient-to-br from-[#0F2419] via-[#14532D] to-[#0F2419] text-white p-4 sm:p-5 space-y-4 shadow-md"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#B48327]/25 border border-[#FDE68A]/35 text-[#FDE68A] flex items-center justify-center shrink-0">
                  <Crown className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[#FDE68A] tracking-wide">
                    Premium · Coming Soon
                  </p>
                  <h3 className="font-serif text-base sm:text-lg font-semibold text-white leading-snug mt-0.5">
                    {language === 'hinglish'
                      ? 'Aane Wale Khaas Family Features'
                      : 'Upcoming Family Experience Upgrades'}
                  </h3>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {upcomingItems.map((item) => {
                const ItemIcon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-xl border border-white/15 bg-white/8 p-3 flex items-start gap-2.5"
                  >
                    <ItemIcon className="w-4 h-4 text-[#FDE68A] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-emerald-100/85 leading-relaxed mt-0.5">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-xl border border-[#FDE68A]/25 bg-black/20 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-emerald-50/95 leading-relaxed">
              <Lock className="w-4 h-4 text-[#FDE68A] shrink-0 mt-0.5" />
              <p>
                {language === 'hinglish'
                  ? 'Bharosa rakhein: Hamari core family chat, Al-Quran (Arabic + Hindi) aur SOS Emergency safety hamesha sabhi family members ke liye active aur protected rahegi.'
                  : 'Our promise: Core private family chat, Al-Quran (Arabic + Hindi), and SOS Emergency safety remain active and protected for every member.'}
              </p>
            </div>
          </section>
        </div>

        {/* Footer Close Bar */}
        <div className="px-4 sm:px-5 py-3 border-t border-[#E2EBE4] bg-white flex items-center justify-end shrink-0 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] w-full sm:w-auto px-5 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold transition-colors"
          >
            {language === 'hinglish' ? 'Samajh Aa Gaya · Band Karein' : 'Got It · Close Guide'}
          </button>
        </div>
      </div>
    </div>
  );
};
