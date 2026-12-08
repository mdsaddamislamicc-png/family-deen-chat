/**
 * Pure native Unicode Emoji Catalog (1,000+ unique emojis) with English & Hinglish
 * search keywords, organized into 8 clean WhatsApp-style categories.
 * Zero external APIs and zero image assets.
 */

export type EmojiCategoryId =
  | 'recent'
  | 'smileys'
  | 'gestures'
  | 'hearts'
  | 'food'
  | 'nature'
  | 'travel'
  | 'symbols';

export interface EmojiEntry {
  emoji: string;
  keywords: string;
  categoryId: Exclude<EmojiCategoryId, 'recent'>;
}

export interface EmojiCategoryMeta {
  id: EmojiCategoryId;
  label: string;
  shortLabel: string;
  icon: string;
}

export const RECENT_EMOJIS_STORAGE_KEY = 'fdc_recent_emojis_v1';
export const MAX_RECENT_EMOJIS = 24;

export const DEFAULT_QUICK_RECENT_EMOJIS: readonly string[] = [
  '🤲', '❤️', '😂', '👍', '🕌', '🌙', '😊', '🥰',
  '🙏', '✨', '🌹', '☕', '🕋', '📿', '🔥', '💯',
  '😍', '😢', '🎉', '🤝', '🤍', '⭐', '🕊️', '🎂',
];

export const EMOJI_CATEGORY_META: readonly EmojiCategoryMeta[] = [
  { id: 'recent', label: 'Recent', shortLabel: 'Recent', icon: '🕒' },
  { id: 'smileys', label: 'Smileys & Emotion', shortLabel: 'Smileys', icon: '😊' },
  { id: 'gestures', label: 'Gestures & Deen', shortLabel: 'Gestures', icon: '🤲' },
  { id: 'hearts', label: 'Hearts & Love', shortLabel: 'Hearts', icon: '❤️' },
  { id: 'food', label: 'Food, Tea & Drinks', shortLabel: 'Food', icon: '☕' },
  { id: 'nature', label: 'Nature & Flowers', shortLabel: 'Nature', icon: '🌹' },
  { id: 'travel', label: 'Travel & Places', shortLabel: 'Travel', icon: '🕌' },
  { id: 'symbols', label: 'Objects & Symbols', shortLabel: 'Symbols', icon: '✨' },
];

type RawGroup = readonly [groupKeywords: string, items: string];

function expandCatalog(
  categoryId: Exclude<EmojiCategoryId, 'recent'>,
  tuples: readonly (readonly [string, string])[],
  groups: readonly RawGroup[] = []
): EmojiEntry[] {
  const out: EmojiEntry[] = [];
  const seenLocal = new Set<string>();
  const push = (emoji: string, kw: string) => {
    const clean = emoji.trim();
    if (!clean || seenLocal.has(clean)) return;
    seenLocal.add(clean);
    out.push({ emoji: clean, keywords: kw.toLowerCase(), categoryId });
  };

  for (const [emoji, kw] of tuples) {
    push(emoji, kw);
  }
  for (const [groupKw, rawList] of groups) {
    const tokens = rawList.trim().split(/\s+/);
    for (const token of tokens) {
      if (!token) continue;
      const pipeIdx = token.indexOf('|');
      if (pipeIdx > 0) {
        const em = token.slice(0, pipeIdx);
        const extra = token.slice(pipeIdx + 1).replace(/_/g, ' ');
        push(em, `${extra} ${groupKw}`);
      } else {
        push(token, groupKw);
      }
    }
  }
  return out;
}

// ── 1. Smileys & Emotion (~185 unique emojis) ──
const SMILEYS_ENTRIES: EmojiEntry[] = expandCatalog(
  'smileys',
  [
    ['😀', 'grinning smile happy khush hasi face'],
    ['😃', 'smiley happy big smile khush hasna'],
    ['😄', 'smile grinning eyes joy khushi hasi'],
    ['😁', 'beaming grin teeth excited khush'],
    ['😆', 'laughing haha hehe xd squinting hasna'],
    ['😅', 'sweat smile relief nervous phew haha'],
    ['🤣', 'rofl rolling laugh lol haha mazak funny hasna'],
    ['😂', 'joy tears laugh lol haha funny mazak hasi'],
    ['🙂', 'slightly smiling soft smile theek okay'],
    ['🙃', 'upside down silly ulta sarcasm'],
    ['🫠', 'melting shy embarrassed pighal'],
    ['😉', 'wink aankh maarna playful joke'],
    ['😊', 'blush warm smile happy pyara khush shukriya'],
    ['😇', 'innocent angel halo masoom blessed nek'],
    ['🥰', 'smiling hearts love pyar mohabbat adoring dil'],
    ['😍', 'heart eyes love mashallah pyar wow beautiful'],
    ['🤩', 'star struck excited wow amazing kamaal zabardast'],
    ['😘', 'kiss blowing love pyar chummi'],
    ['😗', 'kissing face love pyar'],
    ['☺️', 'relaxed soft blush warm smile khush'],
    ['😚', 'kissing closed eyes shy love pyar'],
    ['😙', 'kissing smiling eyes whistle love'],
    ['🥲', 'smiling tear proud emotional khushi aansu'],
    ['😋', 'yum delicious tasty mazedar swadisht yummy'],
    ['😛', 'tongue playful teasing masti'],
    ['😜', 'wink tongue crazy playful masti'],
    ['🤪', 'zany goofy pagal masti funny'],
    ['😝', 'squinting tongue haha teasing masti'],
    ['🤑', 'money mouth rich paisa dollar kamai'],
    ['🤗', 'hugging warm hug gale milna welcome pyar'],
    ['🤭', 'hand over mouth giggle oops sharam'],
    ['🫢', 'eyes open hand over mouth gasp shock hairan'],
    ['🫣', 'peeking eye shy dekhna nervous'],
    ['🤫', 'shushing quiet chup secret shh'],
    ['🤔', 'thinking hmm sochna confused doubt sawal'],
    ['🫡', 'salute respect salaam yes sir ji hazoor'],
    ['🤐', 'zipper mouth silent chup secret'],
    ['🤨', 'raised eyebrow doubt shak really kya'],
    ['😐', 'neutral blank expression theek hai'],
    ['😑', 'expressionless unimpressed bore bas'],
    ['😶', 'no mouth speechless khamosh chup'],
    ['🫥', 'dotted line invisible gayab chhupna'],
    ['😶‍🌫️', 'face in clouds foggy confused kho gaya'],
    ['😏', 'smirk clever smart attitude'],
    ['😒', 'unamused annoyed bore naraz'],
    ['🙄', 'rolling eyes uff whatever had hai'],
    ['😬', 'grimacing awkward oops arre'],
    ['😮‍💨', 'exhaling sigh relief uff thak gaya'],
    ['🤥', 'lying pinocchio jhooth jhootha'],
    ['🫨', 'shaking face shock earthquake hil gaya'],
    ['😌', 'relieved peaceful sukoon shanti alhamdulillah'],
    ['😔', 'pensive sad udas afsos sorry'],
    ['😪', 'sleepy tired neend sust'],
    ['🤤', 'drooling hungry tasty bhook lalach'],
    ['😴', 'sleeping zzz neend so raha good night shab bakhair'],
    ['😷', 'mask sick bimar health safety doctor'],
    ['🤒', 'thermometer fever bukhar bimar tabiyat'],
    ['🤕', 'bandage hurt chot dard get well'],
    ['🤢', 'nauseated sick ulti tabiyat kharab'],
    ['🤮', 'vomiting sick ulti disgusted'],
    ['🤧', 'sneezing cold zukam chheenk alhamdulillah'],
    ['🥵', 'hot sweating garmi pasina dhoop'],
    ['🥶', 'cold freezing thand sardi barf'],
    ['🥴', 'woozy dizzy chakkar confused'],
    ['😵', 'dizzy knocked out chakkar behosh'],
    ['😵‍💫', 'spiral eyes dizzy confused chakkar'],
    ['🤯', 'exploding head mind blown shock hairan wow'],
    ['🤠', 'cowboy hat fun yeehaw'],
    ['🥳', 'partying celebration mubarak eid birthday jashn'],
    ['🥸', 'disguised glasses mustache funny'],
    ['😎', 'sunglasses cool swag hero smart'],
    ['🤓', 'nerd glasses study padhai smart'],
    ['🧐', 'monocle inspect check dhyan se'],
    ['😕', 'confused unsure samajh nahi aaya'],
    ['🫤', 'diagonal mouth meh unsure theek'],
    ['😟', 'worried chinta fikar pareshan'],
    ['🙁', 'slightly frowning sad udas'],
    ['☹️', 'frowning sad udas afsos'],
    ['😮', 'open mouth surprised oh arre'],
    ['😯', 'hushed surprised wow chup'],
    ['😲', 'astonished shocked hairan omg'],
    ['😳', 'flushed embarrassed sharam shock'],
    ['🥺', 'pleading puppy eyes please maaf karo sorry'],
    ['🥹', 'holding back tears emotional proud shukr'],
    ['😦', 'frowning open mouth shock arre'],
    ['😧', 'anguished worried pareshan dard'],
    ['😨', 'fearful scared dar khauf'],
    ['😰', 'anxious sweat nervous tension ghabrahat'],
    ['😥', 'sad relieved udas dukh phew'],
    ['😢', 'crying tear sad rona aansu dukh'],
    ['😭', 'loudly crying sobbing rona bahut dukh aansu'],
    ['😱', 'scream fear shock dar baap re'],
    ['😖', 'confounded frustrated pareshan'],
    ['😣', 'persevering struggle mushkil sabr'],
    ['😞', 'disappointed udas nirash mayus'],
    ['😓', 'downcast sweat tired mehnat tension'],
    ['😩', 'weary exhausted thak gaya uff'],
    ['😫', 'tired frustrated bahut thakan'],
    ['🥱', 'yawning sleepy neend jamhai bore'],
    ['😤', 'triumph steam gussa nakhra proud'],
    ['😡', 'enraged pouting angry gussa naraz'],
    ['😠', 'angry mad gussa naraz'],
    ['🤬', 'cursing angry symbols bahut gussa'],
    ['😈', 'smiling devil mischievous shaitan shararat'],
    ['👿', 'angry devil imp gussa'],
    ['💀', 'skull dead funny khatam lol'],
    ['☠️', 'skull crossbones danger khatra'],
    ['💩', 'poop funny bakwas'],
    ['🤡', 'clown joker funny mazak'],
    ['👹', 'ogre monster bhoot'],
    ['👺', 'goblin monster mask'],
    ['👻', 'ghost boo bhoot funny'],
    ['👽', 'alien space ufo'],
    ['👾', 'space invader game pixel'],
    ['🤖', 'robot ai tech bot machine'],
    ['😺', 'smiling cat billi happy'],
    ['😸', 'grinning cat billi laugh'],
    ['😹', 'joy cat billi tears lol'],
    ['😻', 'heart eyes cat billi love'],
    ['😼', 'smirk cat billi clever'],
    ['😽', 'kissing cat billi love'],
    ['🙀', 'weary cat billi shock'],
    ['😿', 'crying cat billi sad'],
    ['😾', 'pouting cat billi angry'],
    ['🙈', 'see no evil monkey bandar shy sharam oops'],
    ['🙉', 'hear no evil monkey bandar chup'],
    ['🙊', 'speak no evil monkey bandar oops secret'],
    ['🙂‍↔️', 'head shaking no nahi'],
    ['🙂‍↕️', 'head nodding yes haan ji'],
    ['💋', 'kiss mark lipstick pyar'],
    ['💯', 'hundred perfect bilkul sahi 100 pakka'],
    ['💢', 'anger symbol gussa'],
    ['💥', 'boom collision dhamaka explosion'],
    ['💫', 'dizzy star sitara chamak sparkle'],
    ['💦', 'sweat droplets pani pasina'],
    ['💨', 'dashing wind bhaag fast hawa'],
    ['🕳️', 'hole gaddha'],
    ['💬', 'speech balloon baat message chat'],
    ['👁️‍🗨️', 'eye speech bubble witness dekhna'],
    ['🗨️', 'left speech bubble baat chat'],
    ['🗯️', 'right anger bubble gussa shout'],
    ['💭', 'thought balloon soch khayal dream'],
    ['💤', 'zzz sleep neend good night'],
  ],
  [
    [
      'emotion expression mood comic',
      '😮‍💨|sigh_relief 😵‍💫|dizzy_eyes 🗣️|speaking_bolna 👤|silhouette_person 👥|people_group 🫂|hug_gale_milna 👣|footprints_kadam 🧠|brain_dimag 🫀|anatomical_heart_dil 🫁|lungs_saans 🦷|tooth_daant 🦴|bone_haddi 👀|eyes_aankhein_dekhna 👁️|eye_aankh_nazar 👅|tongue_jeebh 👄|mouth_lips_honth 🫦|biting_lip 👂|ear_kaan_sunna 🦻|hearing_aid 👃|nose_naak 🫆|fingerprint',
    ],
  ]
);

// ── 2. Gestures & Deen (~215 unique emojis) ──
const GESTURES_ENTRIES: EmojiEntry[] = expandCatalog(
  'gestures',
  [
    ['🤲', 'dua palms up together prayer ameen aameen islamic deen barkat salam'],
    ['🤲🏻', 'dua light skin prayer ameen islamic'],
    ['🤲🏼', 'dua medium light prayer ameen islamic'],
    ['🤲🏽', 'dua medium skin prayer ameen islamic'],
    ['🤲🏾', 'dua medium dark prayer ameen islamic'],
    ['🤲🏿', 'dua dark skin prayer ameen islamic'],
    ['🕌', 'mosque masjid namaz jumma jummah eid ramzan ramadan islamic deen'],
    ['🕋', 'kaaba makkah mecca hajj umrah qibla islamic deen'],
    ['📿', 'prayer beads tasbeeh tasbih zikr dhikr subhanallah alhamdulillah islamic'],
    ['☪️', 'star crescent islam muslim islamic deen eid ramzan'],
    ['🌙', 'crescent moon chand chaand eid ramzan ramadan chand raat night'],
    ['⭐', 'star sitara tara mashallah best rating'],
    ['🌟', 'glowing star chamak sitara noor mashallah'],
    ['✨', 'sparkles noor chamak mashallah subhanallah clean'],
    ['🕊️', 'dove peace aman shanti salam assalam'],
    ['📖', 'open book quran tilawat padhai knowledge ilm deen'],
    ['🕯️', 'candle roshni noor dua night'],
    ['🏮', 'lantern fanoos ramzan ramadan eid light'],
    ['🧎', 'kneeling sujood sajda namaz prayer'],
    ['🧕', 'hijab headscarf sister muslimah modesty purdah'],
    ['🧕🏻', 'hijab light sister muslimah'],
    ['🧕🏼', 'hijab medium light sister muslimah'],
    ['🧕🏽', 'hijab medium sister muslimah'],
    ['🧕🏾', 'hijab medium dark sister muslimah'],
    ['👳', 'turban pagdi topi brother uncle'],
    ['👳‍♂️', 'man turban brother uncle islamic'],
    ['🧔', 'beard dadhi sunnah brother'],
    ['🧔‍♂️', 'man beard sunnah brother'],
    ['🤝', 'handshake salam assalam deal dosti milna welcome agreement'],
    ['👍', 'thumbs up ok yes like sahi badhiya theek haan achha'],
    ['👍🏻', 'thumbs up light ok yes'],
    ['👍🏼', 'thumbs up medium light ok yes'],
    ['👍🏽', 'thumbs up medium ok yes'],
    ['👍🏾', 'thumbs up medium dark ok yes'],
    ['👍🏿', 'thumbs up dark ok yes'],
    ['👎', 'thumbs down no dislike galat nahi'],
    ['👌', 'ok hand perfect zabardast mast super badhiya'],
    ['👌🏽', 'ok hand medium perfect'],
    ['🤌', 'pinched fingers kya matlab wah chef'],
    ['🤏', 'pinching hand thoda little bit small'],
    ['✌️', 'victory peace jeet two v sign'],
    ['✌🏽', 'victory peace medium'],
    ['🤞', 'crossed fingers hope ummeed inshallah luck'],
    ['🫰', 'finger heart love snap paisa'],
    ['🤟', 'love you gesture rock'],
    ['🤘', 'rock on horn sign'],
    ['🤙', 'call me phone shaka baat'],
    ['👋', 'wave hello salam assalam bye khuda hafiz allah hafiz'],
    ['👋🏻', 'wave light hello salam bye'],
    ['👋🏽', 'wave medium hello salam bye'],
    ['🤚', 'raised back hand stop salam'],
    ['🖐️', 'hand splayed five stop high five'],
    ['✋', 'raised hand stop ruk ja salam high five'],
    ['🖖', 'vulcan salute hand'],
    ['🫱', 'rightwards hand shake reach'],
    ['🫲', 'leftwards hand shake reach'],
    ['🫳', 'palm down hand'],
    ['🫴', 'palm up hand offer'],
    ['🫷', 'leftwards pushing hand stop'],
    ['🫸', 'rightwards pushing hand stop'],
    ['👏', 'clap applause taali shabash mubarak wah'],
    ['👏🏻', 'clap light taali shabash'],
    ['👏🏽', 'clap medium taali shabash'],
    ['🙌', 'raising hands hooray shukr alhamdulillah mubarak'],
    ['🙌🏻', 'raising hands light alhamdulillah'],
    ['🙌🏽', 'raising hands medium alhamdulillah'],
    ['🫶', 'heart hands love dil pyar family thanks'],
    ['🫶🏻', 'heart hands light love'],
    ['🫶🏽', 'heart hands medium love'],
    ['👐', 'open hands hug welcome khula'],
    ['🙏', 'folded hands prayer dua please thanks shukriya jazakallah maaf sorry namaste'],
    ['🙏🏻', 'folded hands light thanks dua'],
    ['🙏🏼', 'folded hands medium light thanks dua'],
    ['🙏🏽', 'folded hands medium thanks dua'],
    ['🙏🏾', 'folded hands medium dark thanks dua'],
    ['🙏🏿', 'folded hands dark thanks dua'],
    ['✍️', 'writing hand likhna note sign'],
    ['💅', 'nail polish mehndi ready'],
    ['🤳', 'selfie phone photo camera'],
    ['💪', 'flexed biceps strong taqat himmat gym power'],
    ['💪🏽', 'strong medium taqat power'],
    ['🦾', 'mechanical arm strong robot'],
    ['🦿', 'mechanical leg'],
    ['🦵', 'leg pair'],
    ['🦶', 'foot pair'],
    ['👈', 'point left idhar baaye'],
    ['👉', 'point right udhar daaye'],
    ['👆', 'point up upar'],
    ['🖕', 'middle finger'],
    ['👇', 'point down neeche'],
    ['☝️', 'index pointing up one allah ek tawheed'],
    ['🫵', 'pointing at you tum aap'],
    ['✊', 'raised fist power unity himmat'],
    ['👊', 'oncoming fist punch bro bump'],
    ['🤛', 'left fist bump'],
    ['🤜', 'right fist bump'],
  ],
  [
    [
      'people family parivar age child elder',
      '👶|baby_baccha_beta_beti 🧒|child_baccha 👦|boy_ladka_beta 👧|girl_ladki_beti 🧑|person_insaan 👱|blond 👨|man_aadmi_abbu_bhai 👩|woman_aurat_ammi_behen 🧓|older_elder_buzurg 👴|grandfather_dada_nana_baba 👵|grandmother_dadi_nani_amma 🙍|frowning_udas 🙎|pouting_naraz 🙅|no_gesture_nahi 🙆|ok_gesture_haan 💁|info_hand_madad 🙋|raising_hand_main 🧏|deaf 🙇|bow_respect_sorry 🤦|facepalm_uff_arre 🤦‍♂️|man_facepalm 🤦‍♀️|woman_facepalm 🤷|shrug_pata_nahi 🤷‍♂️|man_shrug 🤷‍♀️|woman_shrug',
    ],
    [
      'profession work kaam helper role',
      '🧑‍⚕️|doctor_nurse_health 👨‍⚕️|doctor_man 👩‍⚕️|doctor_woman 🧑‍🎓|student_graduate_padhai 👨‍🎓|student_boy 👩‍🎓|student_girl 🧑‍🏫|teacher_ustad_aalim 👨‍🏫|teacher_sir 👩‍🏫|teacher_madam 🧑‍⚖️|judge_insaf 🧑‍🌾|farmer_kisan 🧑‍🍳|chef_cook_khana 🧑‍🔧|mechanic 🧑‍🏭|worker 🧑‍💼|office_job 👨‍💼|office_man 👩‍💼|office_woman 🧑‍🔬|scientist 🧑‍💻|developer_computer_coding 🧑‍🎤|singer 🧑‍🎨|artist 🧑‍✈️|pilot_flight 🧑‍🚀|astronaut 🧑‍🚒|firefighter 👮|police 🕵️|detective 💂|guard 🥷|ninja 👷|builder_construction 🫅|crown_royal 🤴|prince_shahzada 👸|princess_shahzadi 🤵|groom_dulha_nikah 👰|bride_dulhan_nikah 🤰|pregnant_mom 🤱|nursing_mother 👼|baby_angel',
    ],
    [
      'activity posture movement daily',
      '🚶|walking_chalna 🚶‍♂️|man_walking 🚶‍♀️|woman_walking 🧍|standing_khada 🏃|running_daudna 🏃‍♂️|man_running 🏃‍♀️|woman_running 💃|celebrating_joy 🕺|celebrating_man 🧖|sauna_relax 🧗|climbing 🏇|horse_riding ⛷️|skiing 🏂|snowboarding 🏌️|golf 🏄|surfing 🚣|rowing_boat 🏊|swimming_tairna ⛹️|basketball 🏋️|gym_weights 🚴|cycling_cycle 🚵|mountain_bike 🤸|cartwheel 🤼|wrestling 🤽|water_polo 🤾|handball 🧘|meditation_sukoon_relax 🛌|sleeping_bed_sona 🛀|bath_nahana',
    ],
    [
      'islamic family values greeting',
      '🧕🏿|hijab_dark 👳‍♀️|turban_woman 🧔‍♀️|beard_person 🧑‍🦯|cane_care 🧑‍🦼|wheelchair_care 🧑‍🦽|wheelchair_manual 💆|massage_relax 💇|haircut 👯|twins_friends 🧙|wise_sage 🧚|fairy_pari 🦸|superhero_hero 🦹|villain',
    ],
  ]
);

// ── 3. Hearts & Love (~85 unique emojis) ──
const HEARTS_ENTRIES: EmojiEntry[] = expandCatalog(
  'hearts',
  [
    ['❤️', 'red heart love dil pyar pyaar mohabbat ishq family jaan'],
    ['🩷', 'pink heart cute love gulabi dil pyar'],
    ['🧡', 'orange heart warm love dil dosti'],
    ['💛', 'yellow heart friendship dosti dil khushi'],
    ['💚', 'green heart islam deen masjid emerald hara dil pyar'],
    ['💙', 'blue heart trust neela dil pyar dosti'],
    ['🩵', 'light blue heart sky calm dil'],
    ['💜', 'purple heart royal love dil'],
    ['🤎', 'brown heart warm earth dil'],
    ['🖤', 'black heart kala dil strong'],
    ['🩶', 'grey heart silver dil'],
    ['🤍', 'white heart pure safed dil salam peace dua'],
    ['💔', 'broken heart tuta dil sad dukh'],
    ['❤️‍🔥', 'heart on fire passion ishq dil josh'],
    ['❤️‍🩹', 'mending heart healing dua get well sabr dil'],
    ['❣️', 'heart exclamation dil pyar'],
    ['💕', 'two hearts double love dil pyar'],
    ['💞', 'revolving hearts love dil pyar'],
    ['💓', 'beating heart dhadkan dil pyar'],
    ['💗', 'growing heart pyar badhna dil'],
    ['💖', 'sparkling heart chamakta dil pyar love'],
    ['💘', 'heart arrow love cupid dil'],
    ['💝', 'heart ribbon gift tohfa dil pyar'],
    ['💟', 'heart decoration dil'],
    ['💌', 'love letter khat pyaar message invitation'],
    ['💐', 'bouquet flowers guldasta tohfa mubarak'],
    ['💍', 'ring anguthi nikah shadi engagement'],
    ['💎', 'gem diamond heera qeemti precious'],
    ['💒', 'wedding hall shadi nikah'],
    ['🎁', 'gift present tohfa eidi birthday mubarak'],
    ['🎀', 'ribbon bow cute gift'],
    ['🧸', 'teddy bear cute baccha gift pyar'],
    ['👪', 'family parivar ammi abbu bacche ghar'],
    ['👨‍👩‍👧', 'family parents daughter beti parivar'],
    ['👨‍👩‍👧‍👦', 'family parents kids parivar khandan'],
    ['👨‍👩‍👦‍👦', 'family parents sons parivar'],
    ['👨‍👩‍👧‍👧', 'family parents daughters parivar'],
    ['👩‍👦', 'mother son ammi beta'],
    ['👩‍👧', 'mother daughter ammi beti'],
    ['👩‍👧‍👦', 'mother kids ammi bacche'],
    ['👨‍👦', 'father son abbu beta'],
    ['👨‍👧', 'father daughter abbu beti'],
    ['👨‍👧‍👦', 'father kids abbu bacche'],
    ['🧑‍🧑‍🧒', 'family together parivar unity'],
    ['🧑‍🧑‍🧒‍🧒', 'big family khandan unity'],
    ['💑', 'couple heart shohar biwi husband wife nikah'],
    ['👩‍❤️‍👨', 'wife husband heart nikah shadi pyar'],
    ['💏', 'couple kiss love pyar'],
    ['👫', 'couple holding hands husband wife saath'],
    ['👬', 'two brothers friends dost bhai'],
    ['👭', 'two sisters friends dost behen'],
    ['🧑‍🤝‍🧑', 'holding hands together dosti saath unity'],
    ['♥', 'heart suit card dil'],
    ['❣', 'heavy heart exclamation'],
    ['❤', 'classic red heart dil'],
    ['🌹', 'red rose gulab phool love pyar'],
    ['🥀', 'wilted rose murjhaya phool sad'],
    ['🌺', 'hibiscus flower phool'],
    ['🌸', 'cherry blossom gulabi phool spring'],
    ['🌷', 'tulip flower phool gift'],
    ['🪷', 'lotus kamal flower peace'],
    ['🪻', 'hyacinth purple flower'],
    ['🏵️', 'rosette flower badge'],
    ['💮', 'white flower well done phool'],
    ['🎆', 'fireworks eid celebration jashn'],
    ['🎇', 'sparkler phuljhadi celebration'],
    ['🎊', 'confetti ball mubarak jashn eid'],
    ['🎉', 'party popper mubarak congrats badhai eid birthday'],
    ['🎈', 'balloon gubbara birthday party'],
    ['🪅', 'pinata party celebration'],
    ['🪩', 'mirror ball party shine'],
    ['🫶🏼', 'heart hands medium light love'],
    ['🫶🏾', 'heart hands medium dark love'],
    ['🫶🏿', 'heart hands dark love'],
    ['👑', 'crown taj king queen ammi abbu best'],
    ['🦋', 'butterfly titli beautiful delicate'],
    ['🥂', 'cheers toast celebration drink mubarak'],
    ['🍰', 'cake slice mubarak mithai'],
    ['🍫', 'chocolate sweet mithai gift'],
    ['🍓', 'strawberry sweet berry'],
    ['🍒', 'cherries sweet fruit'],
    ['🎶', 'musical notes nasheed melody'],
    ['♾️', 'infinity hamesha forever pyar'],
    ['🪅', 'festive celebration'],
    ['🫧', 'bubbles soft clean cute'],
  ]
);

// ── 4. Food, Tea & Drinks (~145 unique emojis) ──
const FOOD_ENTRIES: EmojiEntry[] = expandCatalog(
  'food',
  [
    ['☕', 'tea chai coffee hot drink garam morning subah nashta'],
    ['🫖', 'teapot chai kettle adrak masala tea'],
    ['🍵', 'green tea kahwa matcha cup chai'],
    ['🧋', 'bubble tea boba cold drink'],
    ['🥛', 'milk doodh glass lassi sehri health'],
    ['🍯', 'honey shahad sweet sunnah shifa'],
    ['🥤', 'cup straw cold drink sharbat roohafza juice'],
    ['🧃', 'juice box mango drink'],
    ['🧉', 'mate herbal tea drink'],
    ['🧊', 'ice cube barf thanda'],
    ['💧', 'water pani droplet zamzam'],
    ['🍼', 'baby bottle doodh baccha'],
    ['🍇', 'grapes angoor fruit phal'],
    ['🍈', 'melon kharbuza fruit'],
    ['🍉', 'watermelon tarbooz fruit iftar summer'],
    ['🍊', 'orange santra tangerine fruit'],
    ['🍋', 'lemon nimbu shikanji lime'],
    ['🍋‍🟩', 'lime nimbu green citrus'],
    ['🍌', 'banana kela fruit'],
    ['🍍', 'pineapple ananas fruit'],
    ['🥭', 'mango aam fruit king summer'],
    ['🍎', 'red apple seb fruit health'],
    ['🍏', 'green apple seb fruit'],
    ['🍐', 'pear nashpati fruit'],
    ['🍑', 'peach aadu fruit'],
    ['🍒', 'cherries cherry fruit'],
    ['🍓', 'strawberry fruit berry'],
    ['🫐', 'blueberries berry fruit'],
    ['🥝', 'kiwi fruit green'],
    ['🍅', 'tomato tamatar sabzi'],
    ['🫒', 'olive zaitoon sunnah oil'],
    ['🥥', 'coconut nariyal pani'],
    ['🥑', 'avocado fruit salad'],
    ['🍆', 'eggplant baingan sabzi'],
    ['🥔', 'potato aloo sabzi'],
    ['🥕', 'carrot gajar halwa sabzi'],
    ['🌽', 'corn bhutta makka'],
    ['🌶️', 'hot pepper mirchi spicy teekha'],
    ['🫑', 'bell pepper shimla mirch'],
    ['🥒', 'cucumber kheera salad'],
    ['🥬', 'leafy green palak saag sabzi'],
    ['🥦', 'broccoli green vegetable'],
    ['🧄', 'garlic lahsun masala'],
    ['🧅', 'onion pyaaz masala'],
    ['🫚', 'ginger adrak chai masala'],
    ['🫛', 'pea pod matar sabzi'],
    ['🍄', 'mushroom sabzi'],
    ['🍄‍🟫', 'brown mushroom'],
    ['🥜', 'peanuts moongfali dry fruit'],
    ['🫘', 'beans rajma dal chana'],
    ['🌰', 'chestnut badam nut khajoor dates'],
    ['🍞', 'bread toast double roti nashta'],
    ['🥐', 'croissant bakery nashta'],
    ['🥖', 'baguette bread'],
    ['🫓', 'flatbread roti naan paratha chapati kulcha'],
    ['🥨', 'pretzel snack'],
    ['🥯', 'bagel bread'],
    ['🥞', 'pancakes nashta breakfast sweet'],
    ['🧇', 'waffle breakfast sweet'],
    ['🧀', 'cheese paneer'],
    ['🍖', 'meat bone gosht nihari'],
    ['🍗', 'poultry leg chicken tangdi tandoori'],
    ['🥩', 'cut of meat steak gosht'],
    ['🍔', 'burger fast food snack'],
    ['🍟', 'fries french fries aloo snack'],
    ['🍕', 'pizza cheese party food'],
    ['🌭', 'hot dog sandwich'],
    ['🥪', 'sandwich nashta lunch'],
    ['🌮', 'taco wrap snack'],
    ['🌯', 'burrito roll kathi shawarma'],
    ['🫔', 'tamale wrap'],
    ['🥙', 'stuffed flatbread pita shawarma falafel'],
    ['🧆', 'falafel pakora kabab snack iftar'],
    ['🥚', 'egg anda nashta'],
    ['🍳', 'cooking omelette anda fry nashta'],
    ['🥘', 'shallow pan paella biryani pulao kadhai handi khana'],
    ['🍲', 'pot of food salan korma stew dal khana'],
    ['🫕', 'fondue pot cheese'],
    ['🥣', 'bowl spoon kheer khichdi soup daliya sehri'],
    ['🥗', 'green salad healthy raita'],
    ['🍿', 'popcorn movie snack'],
    ['🧈', 'butter makkhan ghee'],
    ['🧂', 'salt namak'],
    ['🥫', 'canned food tin'],
    ['🍱', 'bento box tiffin lunch dabba'],
    ['🍘', 'rice cracker papad'],
    ['🍙', 'rice ball chawal'],
    ['🍚', 'cooked rice chawal pulao biryani khana'],
    ['🍛', 'curry rice biryani dal chawal rajma khana dawat'],
    ['🍜', 'steaming bowl noodles maggi ramen soup'],
    ['🍝', 'spaghetti pasta'],
    ['🍠', 'roasted sweet potato shakarkandi'],
    ['🍢', 'oden skewer seekh kebab'],
    ['🍣', 'sushi fish rice'],
    ['🍤', 'fried shrimp prawn pakora'],
    ['🍥', 'fish cake'],
    ['🥮', 'moon cake mithai barfi'],
    ['🍡', 'dango sweet gulab jamun'],
    ['🥟', 'dumpling momos samosa gujiya iftar'],
    ['🥠', 'fortune cookie biscuit'],
    ['🥡', 'takeout box parcel delivery'],
    ['🦀', 'crab seafood'],
    ['🦞', 'lobster seafood'],
    ['🦐', 'shrimp jhinga seafood'],
    ['🦑', 'squid seafood'],
    ['🦪', 'oyster pearl'],
    ['🍦', 'soft ice cream kulfi thanda sweet'],
    ['🍧', 'shaved ice gola barf'],
    ['🍨', 'ice cream bowl kulfi dessert'],
    ['🍩', 'doughnut donut sweet mithai'],
    ['🍪', 'cookie biscuit chai snack'],
    ['🎂', 'birthday cake salgirah mubarak celebration'],
    ['🍰', 'shortcake pastry cake sweet'],
    ['🧁', 'cupcake muffin sweet'],
    ['🥧', 'pie halwa tart sweet'],
    ['🍫', 'chocolate bar meetha sweet'],
    ['🍬', 'candy toffee meetha'],
    ['🍭', 'lollipop candy baccha'],
    ['🍮', 'custard pudding kheer firni sheer khurma'],
    ['🍽️', 'fork knife plate dawat dinner khana'],
    ['🍴', 'fork knife eat khana'],
    ['🥄', 'spoon chammach'],
    ['🔪', 'kitchen knife chaku'],
    ['🫙', 'jar achar pickle masala'],
    ['🏺', 'amphora matka pot'],
    ['🥢', 'chopsticks noodles'],
    ['🫗', 'pouring liquid water tea glass'],
    ['🌴', 'palm date tree khajoor iftar ramzan'],
    ['🧃', 'tetra juice sharbat'],
    ['🥤', 'soda soft drink'],
    ['🥥', 'nariyal dry fruit'],
    ['🧁', 'sweet dessert'],
    ['🍾', 'bottle sparkling celebration'],
    ['🥂', 'clinking glasses celebration'],
    ['🥧', 'baked dessert'],
  ],
  [
    [
      'food snack grain spice kitchen',
      '🌾|wheat_gehun_ata 🌿|mint_pudina_dhaniya 🫑|capsicum 🥬|cabbage_gobhi 🌽|sweet_corn 🫜|root_veg_mooli_chukandar 🍞|toast 🥯|bun 🥨|twist_snack 🍿|makka_snack 🍲|nihari_haleem 🍛|khana_dawat 🥘|biryani_pulao',
    ],
  ]
);

// ── 5. Nature & Flowers (~185 unique emojis) ──
const NATURE_ENTRIES: EmojiEntry[] = expandCatalog(
  'nature',
  [
    ['🌹', 'rose gulab red flower phool'],
    ['🥀', 'wilted flower murjhaya gulab'],
    ['🌷', 'tulip flower phool'],
    ['🌸', 'cherry blossom phool pink spring'],
    ['🌺', 'hibiscus gudhal phool'],
    ['🌻', 'sunflower surajmukhi phool yellow'],
    ['🌼', 'blossom daisy chameli phool'],
    ['🪷', 'lotus kamal phool'],
    ['🪻', 'hyacinth lavender phool'],
    ['💐', 'bouquet guldasta phool'],
    ['💮', 'white flower mogra jasmine'],
    ['🏵️', 'rosette phool'],
    ['🌱', 'seedling paudha grow naya'],
    ['🪴', 'potted plant gamla ghar'],
    ['🌲', 'evergreen tree ped jungle'],
    ['🌳', 'deciduous tree ped chhaon'],
    ['🌴', 'palm tree khajoor date beach'],
    ['🌵', 'cactus desert registan'],
    ['🌾', 'sheaf rice wheat fasal khet'],
    ['🌿', 'herb patti pudina green fresh'],
    ['☘️', 'shamrock green leaf'],
    ['🍀', 'four leaf clover luck barkat'],
    ['🍁', 'maple leaf patjhad autumn'],
    ['🍂', 'fallen leaf patta autumn'],
    ['🍃', 'leaf fluttering wind hawa fresh'],
    ['🪹', 'empty nest ghonsla'],
    ['🪺', 'nest eggs ghonsla'],
    ['🪵', 'wood lakdi log'],
    ['🪨', 'rock patthar stone'],
    ['🐚', 'shell shankh beach'],
    ['🪸', 'coral reef ocean'],
    ['☀️', 'sun suraj dhoop subah morning good morning'],
    ['🌤️', 'sun small cloud mausam'],
    ['⛅', 'sun behind cloud badal mausam'],
    ['🌥️', 'sun large cloud badal'],
    ['🌦️', 'sun rain cloud barish dhoop'],
    ['☁️', 'cloud badal aasman sky'],
    ['🌧️', 'rain cloud barish barsat mausam'],
    ['⛈️', 'thunderstorm toofan barish bijli'],
    ['🌩️', 'lightning cloud bijli'],
    ['🌨️', 'snow cloud barf sardi'],
    ['❄️', 'snowflake barf thand winter'],
    ['☃️', 'snowman barf winter'],
    ['⛄', 'snowman no snow winter'],
    ['🌬️', 'wind face hawa thandi'],
    ['💨', 'gust wind hawa tez'],
    ['🌪️', 'tornado toofan aandhi'],
    ['🌫️', 'fog kohra dhund winter'],
    ['🌈', 'rainbow indradhanush rang sky'],
    ['☔', 'umbrella rain chhata barish'],
    ['☂️', 'umbrella chhata'],
    ['⚡', 'lightning bolt bijli tez fast energy'],
    ['🔥', 'fire aag lit hot zabardast kamaal'],
    ['💧', 'droplet pani boond rain'],
    ['🌊', 'ocean wave lehar samundar pani'],
    ['🌍', 'earth globe europe africa duniya'],
    ['🌎', 'earth globe americas duniya'],
    ['🌏', 'earth globe asia india duniya world'],
    ['🌐', 'globe meridians internet world'],
    ['🌑', 'new moon amavasya chand'],
    ['🌒', 'waxing crescent moon chand eid hilal'],
    ['🌓', 'first quarter moon chand'],
    ['🌔', 'waxing gibbous moon chand'],
    ['🌕', 'full moon purnima chaand raat'],
    ['🌖', 'waning gibbous moon chand'],
    ['🌗', 'last quarter moon chand'],
    ['🌘', 'waning crescent moon chand'],
    ['🌙', 'crescent moon hilal chand eid ramzan'],
    ['🌚', 'new moon face chand funny'],
    ['🌛', 'first quarter moon face'],
    ['🌜', 'last quarter moon face'],
    ['🌝', 'full moon face chand'],
    ['🌞', 'sun with face suraj morning'],
    ['🪐', 'ringed planet saturn space'],
    ['⭐', 'star sitara tara'],
    ['🌟', 'glowing star sitara'],
    ['🌠', 'shooting star tootata tara dua'],
    ['🌌', 'milky way galaxy night aasman'],
    ['☄️', 'comet space star'],
    ['🌅', 'sunrise fajr subah morning suraj'],
    ['🌄', 'sunrise mountains subah fajr'],
    ['🌇', 'sunset maghrib shaam evening'],
    ['🌆', 'cityscape dusk maghrib shaam'],
    ['🌃', 'night stars isha raat good night'],
    ['🌉', 'bridge night raat'],
  ],
  [
    [
      'animal mammal wildlife nature janwar',
      '🐶|dog_kutta 🐱|cat_billi 🐭|mouse_chuha 🐹|hamster 🐰|rabbit_khargosh 🦊|fox_lomdi 🐻|bear_bhalu 🐼|panda 🐻‍❄️|polar_bear 🐨|koala 🐯|tiger_bagh 🦁|lion_sher 🐮|cow_gaay 🐷|pig 🐸|frog_mendhak 🐵|monkey_bandar 🦍|gorilla 🦧|orangutan 🐕|dog 🦮|guide_dog 🐩|poodle 🐺|wolf_bhediya 🦝|raccoon 🐈|cat_billi 🐈‍⬛|black_cat 🐴|horse_ghoda 🫎|moose 🫏|donkey_gadha 🦄|unicorn 🦓|zebra 🦌|deer_hiran 🦬|bison 🐂|ox_bail 🐃|buffalo_bhains 🐄|cow 🐑|sheep_bhed_bakra_eid 🐏|ram_bakra_eid 🐐|goat_bakri_qurbani_eid 🐪|camel_oont_desert 🐫|two_hump_camel_oont 🦙|llama 🦒|giraffe 🐘|elephant_haathi 🦣|mammoth 🦏|rhino 🦛|hippo 🐁|mouse 🐀|rat 🐇|rabbit 🐿️|squirrel_gilehri 🦫|beaver 🦔|hedgehog 🦇|bat_chamgadad 🦥|sloth 🦦|otter 🦨|skunk 🦘|kangaroo 🦡|badger 🐾|paw_prints',
    ],
    [
      'bird parinda sky nature',
      '🐔|chicken_murgi 🐓|rooster_murga_subah 🐣|hatching_chick 🐤|baby_chick_chooza 🐥|chick 🐦|bird_chidiya 🐦‍⬛|black_bird_kauwa 🐧|penguin 🕊️|dove_kabootar_peace 🦅|eagle_baaz_shaheen 🦆|duck_batakh 🦢|swan_hans 🦉|owl_ullu 🦤|dodo 🪶|feather_pankh 🦩|flamingo 🦚|peacock_mor 🦜|parrot_tota 🪽|wing_pankh 🪿|goose',
    ],
    [
      'sea marine reptile insect bug nature',
      '🐢|turtle_kachhua 🐍|snake_saanp 🦎|lizard_chhipkali 🦖|t_rex_dino 🦕|dinosaur 🐊|crocodile_magarmach 🐳|whale 🐋|blue_whale 🐬|dolphin 🦭|seal 🐟|fish_machli 🐠|tropical_fish 🐡|blowfish 🦈|shark 🐙|octopus 🪼|jellyfish 🐌|snail 🦋|butterfly_titli 🐛|caterpillar 🐜|ant_cheenti 🐝|honeybee_madhumakkhi 🪲|beetle 🐞|ladybug 🦗|cricket 🪳|cockroach 🕷️|spider_makdi 🕸️|spider_web 🦂|scorpion_bichhu 🦟|mosquito_machhar 🪰|fly_makkhi 🪱|worm 🦠|microbe_germ',
    ],
  ]
);

// ── 6. Travel & Places (~150 unique emojis) ──
const TRAVEL_ENTRIES: EmojiEntry[] = expandCatalog(
  'travel',
  [
    ['🕌', 'mosque masjid madina namaz jumma eid islamic'],
    ['🕋', 'kaaba makkah mecca hajj umrah saudi qibla'],
    ['⛩️', 'shrine gate travel'],
    ['🛕', 'temple mandir place'],
    ['🕍', 'synagogue place'],
    ['⛪', 'church place'],
    ['⛲', 'fountain park garden'],
    ['⛺', 'tent camp mina hajj'],
    ['🏠', 'house ghar home makaan family'],
    ['🏡', 'house garden ghar home'],
    ['🏘️', 'houses mohalla colony neighborhood'],
    ['🏚️', 'old house purana ghar'],
    ['🏗️', 'construction building'],
    ['🏢', 'office building daftar kaam'],
    ['🏬', 'department store mall bazaar shop'],
    ['🏣', 'post office dak'],
    ['🏥', 'hospital aspatal doctor emergency'],
    ['🏦', 'bank paisa account'],
    ['🏨', 'hotel stay safar room'],
    ['🏪', 'convenience store dukaan shop'],
    ['🏫', 'school madrasa padhai college'],
    ['🏭', 'factory karkhana'],
    ['🏯', 'castle fort qila'],
    ['🏰', 'castle palace mahal'],
    ['🗽', 'statue monument'],
    ['🗼', 'tower minar'],
    ['🏛️', 'classical building court museum'],
    ['🏟️', 'stadium cricket match'],
    ['🏖️', 'beach samundar holiday chhutti'],
    ['🏜️', 'desert registan arab'],
    ['🏝️', 'island tapu beach'],
    ['🏞️', 'national park garden nature'],
    ['⛰️', 'mountain pahad'],
    ['🏔️', 'snow mountain himalaya pahad'],
    ['🗻', 'mount fuji mountain'],
    ['🌋', 'volcano jwalamukhi'],
    ['🏕️', 'camping jungle trip'],
    ['🗺️', 'world map naksha safar'],
    ['🧭', 'compass qibla direction disha'],
    ['🧳', 'luggage suitcase bag safar trip'],
    ['🚗', 'car gadi drive safar'],
    ['🚕', 'taxi cab ola uber gadi'],
    ['🚙', 'suv car gadi family'],
    ['🚌', 'bus safar travel'],
    ['🚎', 'trolleybus bus'],
    ['🏎️', 'racing car fast'],
    ['🚓', 'police car emergency'],
    ['🚑', 'ambulance hospital emergency sos'],
    ['🚒', 'fire engine emergency'],
    ['🚐', 'minibus van'],
    ['🛻', 'pickup truck gadi'],
    ['🚚', 'delivery truck saman'],
    ['🚛', 'lorry truck highway'],
    ['🚜', 'tractor khet gaon'],
    ['🛺', 'auto rickshaw tempo india city'],
    ['🏍️', 'motorcycle bike bullet'],
    ['🛵', 'scooter scooty activa'],
    ['🚲', 'bicycle cycle'],
    ['🛴', 'kick scooter'],
    ['🚂', 'locomotive train rail safar'],
    ['🚆', 'train rail express safar'],
    ['🚇', 'metro subway train'],
    ['🚊', 'tram train'],
    ['🚄', 'high speed train bullet'],
    ['✈️', 'airplane flight jahaj safar umrah hajj airport'],
    ['🛫', 'flight departure takeoff airport'],
    ['🛬', 'flight arrival landing airport pahunch gaya'],
    ['🚁', 'helicopter'],
    ['🚀', 'rocket fast space launch'],
    ['🛸', 'flying saucer ufo'],
    ['🛰️', 'satellite gps network'],
    ['🚢', 'ship jahaj cruise samundar'],
    ['⛴️', 'ferry boat'],
    ['⛵', 'sailboat nao'],
    ['🚤', 'speedboat'],
    ['🛶', 'canoe boat nao'],
    ['⚓', 'anchor port'],
    ['⛽', 'fuel pump petrol diesel'],
    ['🚦', 'traffic light signal'],
    ['🚥', 'horizontal traffic light'],
    ['🚧', 'construction work road'],
    ['🛣️', 'motorway highway road sadak'],
    ['🛤️', 'railway track patri'],
    ['🛑', 'stop sign ruk'],
    ['📍', 'round pushpin location pin map jagah'],
    ['📌', 'pushpin note'],
  ],
  [
    [
      'place travel transport city journey safar',
      '🏙️|cityscape_shahar 🌃|night_city 🌆|evening_city 🌇|sunset_city 🌉|night_bridge 🌁|foggy_bridge 🌄|mountain_morning 🌅|sunrise_beach 🌃|raat_shahar 🛖|hut_jhopdi_gaon 🧱|brick_eent 🏛️|hall 🏤|post_office 🏩|hotel 💈|barber_shop 🎪|circus_tent 🎡|ferris_wheel_mela 🎢|roller_coaster 🎠|carousel 🛝|slide_park ♨️|hot_springs ⛱️|beach_umbrella 🚏|bus_stop 🚆|railway 🚞|mountain_rail 🚝|monorail 🚅|bullet_train 🚈|light_rail 🚉|station 🚋|tram_car 🚃|rail_car 🚂|engine 🚍|oncoming_bus 🚔|oncoming_police 🚖|oncoming_taxi 🚘|oncoming_car 🦽|wheelchair 🦼|motor_wheelchair 🛹|skateboard 🛼|roller_skate 🪂|parachute 🛩️|small_plane 💺|seat_ticket 🚠|cable_car 🚡|tramway 🚟|suspension_rail 🛳️|passenger_ship 🛥️|motor_boat 🛟|lifebuoy_save 🛞|wheel_tyre 🚨|siren_sos_alert 🛢️|oil_drum 🗿|moai_statue 🗾|japan_map 🚩|red_flag',
    ],
    [
      'clock time waqt namaz hour ghadi',
      '🕛|twelve_12 🕧|twelve_thirty 🕐|one_1 🕜|one_thirty 🕑|two_2 🕝|two_thirty 🕒|three_3 🕞|three_thirty 🕓|four_4 🕟|four_thirty 🕔|five_5 🕠|five_thirty 🕕|six_6 🕡|six_thirty 🕖|seven_7 🕢|seven_thirty 🕗|eight_8 🕣|eight_thirty 🕘|nine_9 🕤|nine_thirty 🕙|ten_10 🕥|ten_thirty 🕚|eleven_11 🕦|eleven_thirty',
    ],
  ]
);

// ── 7. Objects & Symbols (~295 unique emojis) ──
const SYMBOLS_ENTRIES: EmojiEntry[] = expandCatalog(
  'symbols',
  [
    ['📱', 'mobile phone smartphone call message'],
    ['📲', 'phone arrow call incoming'],
    ['☎️', 'telephone landline call'],
    ['📞', 'telephone receiver phone call baat'],
    ['💻', 'laptop computer work'],
    ['🖥️', 'desktop computer monitor'],
    ['⌨️', 'keyboard typing'],
    ['🖨️', 'printer print'],
    ['📸', 'camera flash photo tasveer'],
    ['📷', 'camera photo picture'],
    ['📹', 'video camera record'],
    ['🎥', 'movie camera video'],
    ['🎙️', 'studio mic audio voice'],
    ['🎤', 'microphone mic voice'],
    ['🎧', 'headphones music audio sunna'],
    ['🔊', 'speaker loud sound awaz'],
    ['🔇', 'muted silent chup'],
    ['🔔', 'bell notification ghanti alert'],
    ['🔕', 'bell slash mute silent'],
    ['📢', 'loudspeaker announcement elaan'],
    ['📣', 'megaphone broadcast elaan'],
    ['🔋', 'battery full charge'],
    ['🪫', 'low battery charge'],
    ['🔌', 'electric plug charger'],
    ['💡', 'light bulb idea roshni dimag'],
    ['🔦', 'flashlight torch roshni'],
    ['🕯️', 'candle mombatti roshni'],
    ['🪔', 'diya lamp deepak light roshni'],
    ['📚', 'books kitabein padhai study ilm'],
    ['📖', 'open book quran kitab tilawat'],
    ['📗', 'green book quran islamic kitab'],
    ['📘', 'blue book kitab'],
    ['📙', 'orange book kitab'],
    ['📕', 'red book kitab'],
    ['📓', 'notebook copy'],
    ['📝', 'memo note likhna list'],
    ['📜', 'scroll farman dua history'],
    ['📄', 'page document pdf file'],
    ['📃', 'page curl document'],
    ['📑', 'bookmark tabs'],
    ['🗓️', 'spiral calendar date tarikh'],
    ['📅', 'calendar date tarikh schedule'],
    ['📋', 'clipboard checklist'],
    ['📁', 'folder file'],
    ['✉️', 'envelope mail email khat'],
    ['📧', 'email message mail'],
    ['📩', 'envelope arrow sent received'],
    ['📦', 'package parcel box delivery'],
    ['✏️', 'pencil likhna'],
    ['🖊️', 'pen kalam likhna'],
    ['🖋️', 'fountain pen kalam'],
    ['🔑', 'key chabi unlock'],
    ['🗝️', 'old key chabi'],
    ['🔒', 'locked lock tala private safe security'],
    ['🔓', 'unlocked khula'],
    ['🔐', 'locked key secure safe'],
    ['🛡️', 'shield safety protection family security suraksha'],
    ['⏰', 'alarm clock fajr uthna wake up time'],
    ['⏱️', 'stopwatch timer'],
    ['⏲️', 'timer countdown'],
    ['⏳', 'hourglass flowing time intezar wait'],
    ['⌚', 'watch ghadi time'],
    ['💰', 'money bag paisa daulat zakat sadqa'],
    ['💵', 'dollar bank note paisa'],
    ['💴', 'yen note paisa'],
    ['💶', 'euro note paisa'],
    ['💷', 'pound note paisa'],
    ['🪙', 'coin sikka paisa'],
    ['💳', 'credit card payment bank'],
    ['🧾', 'receipt bill rasid'],
    ['💊', 'pill medicine dawai health'],
    ['🩺', 'stethoscope doctor checkup'],
    ['🩹', 'bandage patti health'],
    ['🌡️', 'thermometer bukhar fever'],
    ['🧼', 'soap sabun wuzu clean saaf'],
    ['🪥', 'toothbrush miswak clean'],
    ['🏆', 'trophy jeet win first award'],
    ['🥇', 'gold medal first winner'],
    ['🥈', 'silver medal second'],
    ['🥉', 'bronze medal third'],
    ['🏅', 'sports medal award'],
    ['🎯', 'target bullseye goal'],
    ['🏏', 'cricket bat ball match india'],
    ['⚽', 'soccer football match'],
    ['🏀', 'basketball'],
    ['🏸', 'badminton shuttle'],
    ['✅', 'check mark green yes done sahi ok complete'],
    ['☑️', 'check box tick done'],
    ['✔️', 'heavy check tick sahi'],
    ['❌', 'cross mark no cancel galat nahi'],
    ['❎', 'cross mark button'],
    ['❓', 'question mark sawal kya why'],
    ['❔', 'white question mark'],
    ['❗', 'exclamation mark urgent important zaroori'],
    ['‼️', 'double exclamation urgent'],
    ['⁉️', 'exclamation question kya'],
    ['⚠️', 'warning alert savdhaan dhyan'],
    ['🚫', 'prohibited no ban mana'],
    ['⛔', 'no entry stop mana'],
    ['🔞', 'no underage 18'],
    ['🆘', 'sos emergency madad help bachao'],
    ['🆕', 'new naya'],
    ['🆓', 'free muft'],
    ['🆗', 'ok theek sahi'],
    ['🔝', 'top best upar'],
    ['🔜', 'soon jaldi'],
    ['♻️', 'recycle clean green'],
    ['ℹ️', 'information jankari'],
    ['➕', 'plus add jodo'],
    ['➖', 'minus kam'],
    ['✖️', 'multiply'],
    ['➗', 'divide'],
    ['🎵', 'music note nasheed'],
    ['🎶', 'notes melody'],
    ['🔔', 'alert ring'],
    ['🇮🇳', 'india flag bharat hindustan tiranga'],
    ['🇵🇰', 'pakistan flag'],
    ['🇸🇦', 'saudi arabia flag makkah madina'],
    ['🇦🇪', 'uae dubai abu dhabi flag'],
    ['🇹🇷', 'turkey turkiye flag'],
    ['🇧🇩', 'bangladesh flag'],
    ['🇮🇩', 'indonesia flag'],
    ['🇲🇾', 'malaysia flag'],
    ['🇪🇬', 'egypt misr flag'],
    ['🇵🇸', 'palestine flag'],
    ['🇶🇦', 'qatar doha flag'],
    ['🇰🇼', 'kuwait flag'],
    ['🇴🇲', 'oman flag'],
    ['🇧🇭', 'bahrain flag'],
    ['🇯🇴', 'jordan flag'],
    ['🇲🇦', 'morocco flag'],
    ['🇬🇧', 'uk britain london flag'],
    ['🇺🇸', 'usa america flag'],
    ['🇨🇦', 'canada flag'],
    ['🇦🇺', 'australia flag'],
    ['🇸🇬', 'singapore flag'],
    ['🇩🇪', 'germany flag'],
    ['🇫🇷', 'france flag'],
    ['🇿🇦', 'south africa flag'],
    ['🇳🇬', 'nigeria flag'],
    ['🇰🇪', 'kenya flag'],
    ['🇯🇵', 'japan flag'],
    ['🇨🇳', 'china flag'],
    ['🇰🇷', 'south korea flag'],
    ['🇳🇵', 'nepal flag'],
    ['🇱🇰', 'sri lanka flag'],
  ],
  [
    [
      'object home clothing fashion saman kapde',
      '👓|glasses_chashma 🕶️|sunglasses 🥽|goggles 🧣|scarf_dupatta 🧤|gloves 🧥|coat_jacket 🧦|socks 👗|dress_suit 👘|robe_abaya 🥻|sari_saree 👕|tshirt_shirt 👖|jeans_pant 🩳|shorts 👔|tie_office 👚|blouse_kurti 👛|purse_batua 👜|handbag_bag 👝|clutch 🎒|backpack_school_bag 👞|shoe_joota 👟|sneaker 🥾|boot 🥿|flat_shoe 👠|heel_sandal 👡|sandal 🩴|chappal_flipflop 👑|crown_taj 👒|hat 🎩|top_hat 🎓|graduation_cap 🧢|cap_topi 🪖|helmet 💄|lipstick 📿|tasbeeh 🌂|closed_umbrella 🛍️|shopping_bags_bazaar',
    ],
    [
      'object tool home household item saman',
      '🔧|wrench_tool 🔨|hammer_hathoda ⚒️|hammer_pick 🛠️|tools_repair ⛏️|pick 🪚|saw 🔩|nut_bolt ⚙️|gear_settings 🪛|screwdriver 🪜|ladder_seedhi 🧰|toolbox 🧲|magnet ⚖️|balance_scale_insaf ⛓️|chains 🪝|hook 📎|paperclip 🖇️|linked_paperclips 📏|ruler_scale 📐|triangle_ruler ✂️|scissors_kainchi 🗑️|wastebasket_delete_kachra 🗃️|card_file 🗄️|cabinet 📂|open_folder 🗂️|dividers 📰|newspaper_akhbar 🗞️|rolled_newspaper 🏷️|label_tag 🔖|bookmark 💼|briefcase 💹|chart_up 📈|chart_increasing_profit 📉|chart_decreasing 📊|bar_chart 🧮|abacus_hisab 🔭|telescope_chand_dekhna 🔬|microscope 🧬|dna 🧫|petri 🧪|test_tube 💉|syringe_injection 🩸|blood_drop 🩻|xray 🩼|crutch 🛏️|bed_bistar 🛋️|sofa_couch 🪑|chair_kursi 🚪|door_darwaza 🪟|window_khidki 🪞|mirror_aaina 🚿|shower 🛁|bathtub 🪠|plunger 🪣|bucket_balti 🧽|sponge 🧹|broom_jhadu 🧺|basket_tokri 🧻|tissue_roll 🪒|razor 🧴|lotion_bottle 🧷|safety_pin 🧵|thread_dhaga 🪡|needle_sui 🧶|yarn_oon 🪢|knot 🪅|party 🪆|dolls 🪁|kite_patang 🪀|yoyo 🪃|boomerang ♟️|chess_shatranj 🧩|puzzle 🎲|dice_ludo 🎮|video_game 🕹️|joystick 🎳|bowling 🏓|table_tennis 🏐|volleyball 🎾|tennis ⚾|baseball 🥎|softball 🏈|football 🏉|rugby 🏒|hockey 🥊|boxing 🥋|martial_arts ⛸️|ice_skate 🎣|fishing 🤿|diving 🎽|running_shirt 🛷|sled 🥁|drum_dhol 🎺|trumpet 🎸|guitar 🎻|violin 🎹|piano 🎷|saxophone 🪘|long_drum 🪗|accordion 🪈|flute_bansuri 🎬|clapper_movie 🎞️|film_frames 📽️|projector 📺|television_tv 📻|radio 📡|antenna_signal 🧭|compass 🔋|power 💽|minidisc 💾|floppy_save 💿|cd 📀|dvd 🕹️|game 📠|fax 📟|pager ☎️|phone 📮|postbox 📬|mailbox 📪|mailbox_closed 📤|outbox 📥|inbox ✉️|letter 🖋️|pen 🖍️|crayon 🖌️|paintbrush 🎨|palette_art_rang 🖼️|framed_picture_photo 🎭|theater_masks 🎟️|tickets 🎫|ticket 🪙|money 💸|money_wings_kharch',
    ],
    [
      'symbol arrow number shape sign icon',
      '⬆️|arrow_up ↗️|arrow_up_right ➡️|arrow_right ↘️|arrow_down_right ⬇️|arrow_down ↙️|arrow_down_left ⬅️|arrow_left ↖️|arrow_up_left ↕️|arrow_up_down ↔️|arrow_left_right ↩️|arrow_return_reply ↪️|arrow_forward ⤴️|arrow_curve_up ⤵️|arrow_curve_down 🔃|clockwise 🔄|refresh_reload 🔙|back_wapas 🔚|end_khatam 🔛|on 🔝|top_up 🔀|shuffle 🔁|repeat 🔂|repeat_one ▶️|play ⏩|fast_forward ⏭️|next ⏯️|play_pause ◀️|reverse ⏪|rewind ⏮️|previous 🔼|up_button 🔽|down_button ⏸️|pause ⏹️|stop ⏺️|record ⏏️|eject 🎦|cinema 📶|signal_network 🔆|bright_roshni 🔅|dim 📳|vibration 📴|phone_off ♻️|eco ⚜️|fleur 🔱|trident 📛|badge 🔰|beginner ⭕|circle_red 🔴|red_circle 🟠|orange_circle 🟡|yellow_circle 🟢|green_circle 🔵|blue_circle 🟣|purple_circle 🟤|brown_circle ⚫|black_circle ⚪|white_circle 🟥|red_square 🟧|orange_square 🟨|yellow_square 🟩|green_square 🟦|blue_square 🟪|purple_square 🟫|brown_square ⬛|black_square ⬜|white_square 🔶|orange_diamond 🔷|blue_diamond 🔸|small_orange_diamond 🔹|small_blue_diamond 🔺|red_triangle_up 🔻|red_triangle_down 💠|diamond_dot 🔘|radio_button 🔳|white_square_button 🔲|black_square_button ✴️|eight_star ❇️|sparkle_green ✳️|eight_spoked ❇|sparkle 0️⃣|zero_0 1️⃣|one_1 2️⃣|two_2 3️⃣|three_3 4️⃣|four_4 5️⃣|five_5 6️⃣|six_6 7️⃣|seven_7 8️⃣|eight_8 9️⃣|nine_9 🔟|ten_10 #️⃣|hash *️⃣|asterisk 🔠|abc_upper 🔡|abc_lower 🔢|numbers_123 🔣|symbols 🔤|letters_abc 🅰️|blood_a 🅱️|blood_b 🆎|blood_ab 🅾️|blood_o 🆑|clear 🆒|cool 🆔|id Ⓜ️|metro 🆖|no_good 🅿️|parking 🆙|up 🆚|versus 💮|stamp 🉑|accept 🉐|bargain ㊙️|secret ㊗️|congratulations 🔇|quiet 🔈|low_volume 🔉|medium_volume 🔕|no_bell 📣|cheer 🃏|joker 🀄|mahjong 🎴|flower_cards ♠️|spade ♣️|club ♦️|diamond 🏁|checkered_flag 🏳️|white_flag_peace 🏴|black_flag 🚩|triangular_flag ©️|copyright ®️|registered ™️|trademark ⚕️|medical_health ♾️|forever 🟰|equals 〰️|wavy_dash ➰|curly_loop ➿|double_loop 💱|currency_exchange 💲|heavy_dollar 🛐|place_of_worship_ibadat 🕉️|om ☸️|dharma ✡️|star_david ✝️|cross ☦️|orthodox ☮️|peace_symbol ☯️|yin_yang ♈|aries ♉|taurus ♊|gemini ♋|cancer ♌|leo ♍|virgo ♎|libra ♏|scorpio ♐|sagittarius ♑|capricorn ♒|aquarius ♓|pisces ⛎|ophiuchus ☢️|radioactive ☣️|biohazard 🚭|no_smoking 🚯|no_littering 🚱|non_potable 🚳|no_bicycles 🚷|no_pedestrians 📵|no_mobile 🚸|children_crossing 🛂|passport_control 🛃|customs 🛄|baggage_claim 🛅|left_luggage 🚹|mens 🚺|womens 🚼|baby_symbol 🚻|restroom 🚮|litter_bin ♿|wheelchair_access 🚰|potable_water 🏧|atm_bank 🚾|wc',
    ],
  ]
);

export const EMOJI_CATALOG_BY_CATEGORY: Record<
  Exclude<EmojiCategoryId, 'recent'>,
  readonly EmojiEntry[]
> = {
  smileys: SMILEYS_ENTRIES,
  gestures: GESTURES_ENTRIES,
  hearts: HEARTS_ENTRIES,
  food: FOOD_ENTRIES,
  nature: NATURE_ENTRIES,
  travel: TRAVEL_ENTRIES,
  symbols: SYMBOLS_ENTRIES,
};

/**
 * Deduplicated flat index across all 7 static categories for instant keyword search.
 * Order matches natural category priority (Gestures & Deen boosted via keyword match).
 */
export const ALL_UNIQUE_EMOJIS: readonly EmojiEntry[] = (() => {
  const merged = new Map<string, EmojiEntry>();
  const ordered: readonly EmojiEntry[] = [
    ...SMILEYS_ENTRIES,
    ...GESTURES_ENTRIES,
    ...HEARTS_ENTRIES,
    ...FOOD_ENTRIES,
    ...NATURE_ENTRIES,
    ...TRAVEL_ENTRIES,
    ...SYMBOLS_ENTRIES,
  ];
  for (const item of ordered) {
    const existing = merged.get(item.emoji);
    if (!existing) {
      merged.set(item.emoji, item);
    } else if (!existing.keywords.includes(item.keywords)) {
      merged.set(item.emoji, {
        ...existing,
        keywords: `${existing.keywords} ${item.keywords}`,
      });
    }
  }
  return Array.from(merged.values());
})();

export const TOTAL_EMOJI_COUNT = ALL_UNIQUE_EMOJIS.length;

/**
 * Instant multi-token English/Hinglish search across the full 1,000+ emoji catalog.
 */
export function searchEmojiCatalog(query: string, limit = 240): EmojiEntry[] {
  const cleaned = query.trim().toLowerCase();
  if (!cleaned) return [];
  const terms = cleaned.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];

  const emojiExact: EmojiEntry[] = [];
  const leadWordExact: EmojiEntry[] = [];
  const wordExact: EmojiEntry[] = [];
  const wordPrefix: EmojiEntry[] = [];
  const partialMatches: EmojiEntry[] = [];
  const firstTerm = terms[0];

  for (const entry of ALL_UNIQUE_EMOJIS) {
    if (entry.emoji === cleaned) {
      emojiExact.push(entry);
      continue;
    }
    const kw = entry.keywords;
    let allMatch = true;
    for (let i = 0; i < terms.length; i += 1) {
      if (!kw.includes(terms[i])) {
        allMatch = false;
        break;
      }
    }
    if (!allMatch) continue;

    const padded = ` ${kw} `;
    let allWholeWord = true;
    for (let i = 0; i < terms.length; i += 1) {
      if (!padded.includes(` ${terms[i]} `)) {
        allWholeWord = false;
        break;
      }
    }

    if (allWholeWord) {
      const words = kw.split(' ');
      if (words[0] === firstTerm || words[1] === firstTerm) {
        leadWordExact.push(entry);
      } else {
        wordExact.push(entry);
      }
    } else if (padded.includes(` ${firstTerm}`)) {
      wordPrefix.push(entry);
    } else {
      partialMatches.push(entry);
    }
  }

  return emojiExact
    .concat(leadWordExact, wordExact, wordPrefix, partialMatches)
    .slice(0, limit);
}

export function readRecentEmojis(): string[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(RECENT_EMOJIS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed || trimmed.length > 24 || seen.has(trimmed)) continue;
      seen.add(trimmed);
      unique.push(trimmed);
      if (unique.length >= MAX_RECENT_EMOJIS) break;
    }
    return unique;
  } catch {
    return [];
  }
}

export function recordRecentEmoji(emoji: string): string[] {
  const clean = (emoji || '').trim();
  const prev = readRecentEmojis();
  if (!clean || clean.length > 24) return prev;
  const next = [clean, ...prev.filter((e) => e !== clean)].slice(
    0,
    MAX_RECENT_EMOJIS
  );
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        RECENT_EMOJIS_STORAGE_KEY,
        JSON.stringify(next)
      );
    }
  } catch {
    // ignore storage quota errors
  }
  return next;
}
