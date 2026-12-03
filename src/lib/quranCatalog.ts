export interface QuranSurahMeta {
  number: number;
  name: string;
  englishName: string;
  englishNameTranslation: string;
  hindiName: string;
  numberOfAyahs: number;
  revelationType: 'Meccan' | 'Medinan';
  aliases?: string;
}

export interface QuranQuickJumpItem {
  id: string;
  label: string;
  sublabel: string;
  surahNumber: number;
  ayahNumber: number;
  keywords: string;
}

export const QURAN_QUICK_JUMPS: QuranQuickJumpItem[] = [
  {
    id: 'ayatul-kursi',
    label: 'Ayat-ul-Kursi (आयतुल कुर्सी)',
    sublabel: 'Surah Al-Baqarah · Ayah 255',
    surahNumber: 2,
    ayahNumber: 255,
    keywords: 'ayatul kursi ayat ul kursi kursi aytul आयतुल कुर्सी 2:255',
  },
  {
    id: 'amanar-rasul',
    label: 'Amanar-Rasul (Last 2 Ayahs of Baqarah)',
    sublabel: 'Surah Al-Baqarah · Ayah 285',
    surahNumber: 2,
    ayahNumber: 285,
    keywords: 'amanar rasul aamanar rasool baqarah last 285 286',
  },
  {
    id: 'dua-e-kunoot-rabbana',
    label: 'Rabbana Atina Fid-Dunya',
    sublabel: 'Surah Al-Baqarah · Ayah 201',
    surahNumber: 2,
    ayahNumber: 201,
    keywords: 'rabbana atina fid dunya hasanah रब्बना आतिना 2:201',
  },
  {
    id: 'ayat-e-karima',
    label: 'Ayat-e-Karima (La Ilaha Illa Anta)',
    sublabel: 'Surah Al-Anbiya · Ayah 87',
    surahNumber: 21,
    ayahNumber: 87,
    keywords: 'ayat e karima la ilaha illa anta subhanaka yunus 21:87',
  },
  {
    id: 'noor-ayah',
    label: 'Ayat-un-Noor (Allah is the Light)',
    sublabel: 'Surah An-Noor · Ayah 35',
    surahNumber: 24,
    ayahNumber: 35,
    keywords: 'ayat un noor nur light नूर 24:35',
  },
];

// Compact [number, arabicName, englishName, englishTranslation, hindiName, ayahs, type, aliases]
type CompactSurahTuple = [
  number,
  string,
  string,
  string,
  string,
  number,
  'Meccan' | 'Medinan',
  string?,
];

const RAW_SURAHS: CompactSurahTuple[] = [
  [1, 'سُورَةُ ٱلْفَاتِحَةِ', 'Al-Faatiha', 'The Opening', 'अल-फ़ातिहा', 7, 'Meccan', 'fatiha fateha alhamd surah fatiha फ़ातिहा फातिहा'],
  [2, 'سُورَةُ البَقَرَةِ', 'Al-Baqara', 'The Cow', 'अल-बक़रा', 286, 'Medinan', 'baqarah bakra baqra बक़रा बकरा'],
  [3, 'سُورَةُ آلِ عِمْرَانَ', 'Aal-i-Imraan', 'The Family of Imraan', 'आले-इमरान', 200, 'Medinan', 'al imran imraan इमरान'],
  [4, 'سُورَةُ النِّسَاءِ', 'An-Nisaa', 'The Women', 'अन-निसा', 176, 'Medinan', 'nisa nissa निसा'],
  [5, 'سُورَةُ المَائِدَةِ', 'Al-Maaida', 'The Table', 'अल-माइदा', 120, 'Medinan', 'maidah maida माइदा'],
  [6, 'سُورَةُ الأَنْعَامِ', 'Al-An\'aam', 'The Cattle', 'अल-अनआम', 165, 'Meccan', 'anam anaam अनआम'],
  [7, 'سُورَةُ الأَعْرَافِ', 'Al-A\'raaf', 'The Heights', 'अल-आराफ़', 206, 'Meccan', 'araf aaraaf आराफ़'],
  [8, 'سُورَةُ الأَنْفَالِ', 'Al-Anfaal', 'The Spoils of War', 'अल-अनफ़ाल', 75, 'Medinan', 'anfal अनफ़ाल'],
  [9, 'سُورَةُ التَّوْبَةِ', 'At-Tawba', 'The Repentance', 'अत-तौबा', 129, 'Medinan', 'tauba tawbah तौबा'],
  [10, 'سُورَةُ يُونُسَ', 'Yunus', 'Jonas', 'यूनुस', 109, 'Meccan', 'younus यूनुस'],
  [11, 'سُورَةُ هُودٍ', 'Hud', 'Hud', 'हूद', 123, 'Meccan', 'hood हूद'],
  [12, 'سُورَةُ يُوسُفَ', 'Yusuf', 'Joseph', 'यूसुफ़', 111, 'Meccan', 'yousuf yusuf यूसुफ़'],
  [13, 'سُورَةُ الرَّعْدِ', 'Ar-Ra\'d', 'The Thunder', 'अर-रअद', 43, 'Medinan', 'raad rad रअद'],
  [14, 'سُورَةُ إِبْرَاهِيمَ', 'Ibrahim', 'Abraham', 'इब्राहीम', 52, 'Meccan', 'ibraheem इब्राहीम'],
  [15, 'سُورَةُ الحِجْرِ', 'Al-Hijr', 'The Rock', 'अल-हिज्र', 99, 'Meccan', 'hijr हिज्र'],
  [16, 'سُورَةُ النَّحْلِ', 'An-Nahl', 'The Bee', 'अन-नहल', 128, 'Meccan', 'nahl नहल'],
  [17, 'سُورَةُ الإِسْرَاءِ', 'Al-Israa', 'The Night Journey', 'अल-इसरा', 111, 'Meccan', 'isra bani israil इसरा'],
  [18, 'سُورَةُ الكَهْفِ', 'Al-Kahf', 'The Cave', 'अल-कहफ़', 110, 'Meccan', 'kahaf kahf friday jummah कहफ़'],
  [19, 'سُورَةُ مَرْيَمَ', 'Maryam', 'Mary', 'मरयम', 98, 'Meccan', 'mariam maryam मरयम'],
  [20, 'سُورَةُ طه', 'Taa-Haa', 'Taa-Haa', 'ता-हा', 135, 'Meccan', 'taha ta ha ताहा'],
  [21, 'سُورَةُ الأَنْبِيَاءِ', 'Al-Anbiyaa', 'The Prophets', 'अल-अंबिया', 112, 'Meccan', 'ambiya anbiya अंबिया'],
  [22, 'سُورَةُ الحَجِّ', 'Al-Hajj', 'The Pilgrimage', 'अल-हज', 78, 'Medinan', 'haj hajj हज'],
  [23, 'سُورَةُ المُؤْمِنُونَ', 'Al-Muminoon', 'The Believers', 'अल-मुमिनून', 118, 'Meccan', 'muminun mominoon मुमिनून'],
  [24, 'سُورَةُ النُّورِ', 'An-Noor', 'The Light', 'अन-नूर', 64, 'Medinan', 'nur noor नूर'],
  [25, 'سُورَةُ الفُرْقَانِ', 'Al-Furqaan', 'The Criterion', 'अल-फ़ुरक़ान', 77, 'Meccan', 'furqan फ़ुरक़ान'],
  [26, 'سُورَةُ الشُّعَرَاءِ', 'Ash-Shu\'araa', 'The Poets', 'अश-शुअरा', 227, 'Meccan', 'shuara शुअरा'],
  [27, 'سُورَةُ النَّمْلِ', 'An-Naml', 'The Ant', 'अन-नम्ल', 93, 'Meccan', 'naml नम्ल'],
  [28, 'سُورَةُ القَصَصِ', 'Al-Qasas', 'The Stories', 'अल-क़सस', 88, 'Meccan', 'qasas क़सस'],
  [29, 'سُورَةُ العَنْكَبُوتِ', 'Al-Ankaboot', 'The Spider', 'अल-अनकबूत', 69, 'Meccan', 'ankabut अनकबूत'],
  [30, 'سُورَةُ الرُّومِ', 'Ar-Room', 'The Romans', 'अर-रूम', 60, 'Meccan', 'rum room रूम'],
  [31, 'سُورَةُ لُقْمَانَ', 'Luqman', 'Luqman', 'लुक़मान', 34, 'Meccan', 'lukman luqman लुक़मान'],
  [32, 'سُورَةُ السَّجْدَةِ', 'As-Sajda', 'The Prostration', 'अस-सजदा', 30, 'Meccan', 'sajdah sajda सजदा'],
  [33, 'سُورَةُ الأَحْزَابِ', 'Al-Ahzaab', 'The Clans', 'अल-अहज़ाब', 73, 'Medinan', 'ahzab अहज़ाब'],
  [34, 'سُورَةُ سَبَإٍ', 'Saba', 'Sheba', 'सबा', 54, 'Meccan', 'saba सबा'],
  [35, 'سُورَةُ فَاطِرٍ', 'Faatir', 'The Originator', 'फ़ातिर', 45, 'Meccan', 'fatir फ़ातिर'],
  [36, 'سُورَةُ يس', 'Yaseen', 'Yaseen', 'यासीन', 83, 'Meccan', 'yasin yaseen ya sin यासीन'],
  [37, 'سُورَةُ الصَّافَّاتِ', 'As-Saaffaat', 'Those drawn up in Ranks', 'अस-साफ़्फ़ात', 182, 'Meccan', 'saffat साफ़्फ़ात'],
  [38, 'سُورَةُ ص', 'Saad', 'The letter Saad', 'साद', 88, 'Meccan', 'sad saad साद'],
  [39, 'سُورَةُ الزُّمَرِ', 'Az-Zumar', 'The Groups', 'अज़-ज़ुमर', 75, 'Meccan', 'zumar ज़ुमर'],
  [40, 'سُورَةُ غَافِرٍ', 'Ghafir', 'The Forgiver', 'ग़ाफ़िर', 85, 'Meccan', 'momin mumin ghafir ग़ाफ़िर मोमिन'],
  [41, 'سُورَةُ فُصِّلَتْ', 'Fussilat', 'Explained in detail', 'फ़ुस्सिलत', 54, 'Meccan', 'ha meem sajda fussilat फ़ुस्सिलत'],
  [42, 'سُورَةُ الشُّورَى', 'Ash-Shura', 'Consultation', 'अश-शूरा', 53, 'Meccan', 'shura शूरा'],
  [43, 'سُورَةُ الزُّخْرُفِ', 'Az-Zukhruf', 'Ornaments of gold', 'अज़-ज़ुख़रुफ़', 89, 'Meccan', 'zukhruf ज़ुख़रुफ़'],
  [44, 'سُورَةُ الدُّخَانِ', 'Ad-Dukhaan', 'The Smoke', 'अद-दुख़ान', 59, 'Meccan', 'dukhan दुख़ान'],
  [45, 'سُورَةُ الجَاثِيَةِ', 'Al-Jaathiya', 'Crouching', 'अल-जासिया', 37, 'Meccan', 'jathiya जासिया'],
  [46, 'سُورَةُ الأَحْقَافِ', 'Al-Ahqaf', 'The Dunes', 'अल-अहक़ाफ़', 35, 'Meccan', 'ahqaf अहक़ाफ़'],
  [47, 'سُورَةُ مُحَمَّدٍ', 'Muhammad', 'Muhammad', 'मुहम्मद', 38, 'Medinan', 'mohammad muhammad मुहम्मद'],
  [48, 'سُورَةُ الفَتْحِ', 'Al-Fath', 'The Victory', 'अल-फ़तह', 29, 'Medinan', 'fath fateh फ़तह'],
  [49, 'سُورَةُ الحُجُرَاتِ', 'Al-Hujuraat', 'The Inner Apartments', 'अल-हुजुरात', 18, 'Medinan', 'hujurat हुजुरात'],
  [50, 'سُورَةُ ق', 'Qaaf', 'The letter Qaaf', 'क़ाफ़', 45, 'Meccan', 'qaf qaaf क़ाफ़'],
  [51, 'سُورَةُ الذَّارِيَاتِ', 'Adh-Dhaariyat', 'The Winnowing Winds', 'अज़-ज़ारियात', 60, 'Meccan', 'zariyat dhariyat ज़ारियात'],
  [52, 'سُورَةُ الطُّورِ', 'At-Tur', 'The Mount', 'अत-तूर', 49, 'Meccan', 'toor tur तूर'],
  [53, 'سُورَةُ النَّجْمِ', 'An-Najm', 'The Star', 'अन-नज्म', 62, 'Meccan', 'najm नज्म'],
  [54, 'سُورَةُ القَمَرِ', 'Al-Qamar', 'The Moon', 'अल-क़मर', 55, 'Meccan', 'qamar क़मर'],
  [55, 'سُورَةُ الرَّحْمَٰن', 'Ar-Rahmaan', 'The Beneficent', 'अर-रहमान', 78, 'Medinan', 'rehman rahman ar rahman रहमान'],
  [56, 'سُورَةُ الوَاقِعَةِ', 'Al-Waaqia', 'The Inevitable', 'अल-वाक़िआ', 96, 'Meccan', 'waqiah waqia waqiya वाक़िआ'],
  [57, 'سُورَةُ الحَدِيدِ', 'Al-Hadid', 'The Iron', 'अल-हदीद', 29, 'Medinan', 'hadeed hadid हदीद'],
  [58, 'سُورَةُ المُجَادِلَةِ', 'Al-Mujaadila', 'The Pleading Woman', 'अल-मुजादिला', 22, 'Medinan', 'mujadilah मुजादिला'],
  [59, 'سُورَةُ الحَشْرِ', 'Al-Hashr', 'The Exile', 'अल-हश्र', 24, 'Medinan', 'hashr हश्र'],
  [60, 'سُورَةُ المُمْتَحَنَةِ', 'Al-Mumtahana', 'She that is to be examined', 'अल-मुम्तहिना', 13, 'Medinan', 'mumtahinah मुम्तहिना'],
  [61, 'سُورَةُ الصَّفِّ', 'As-Saff', 'The Ranks', 'अस-सफ़', 14, 'Medinan', 'saf saff सफ़'],
  [62, 'سُورَةُ الجُمُعَةِ', 'Al-Jumu\'a', 'Friday', 'अल-जुमुआ', 11, 'Medinan', 'jumuah juma jummah जुमा जुमुआ'],
  [63, 'سُورَةُ المُنَافِقُونَ', 'Al-Munaafiqoon', 'The Hypocrites', 'अल-मुनाफ़िक़ून', 11, 'Medinan', 'munafiqun मुनाफ़िक़ून'],
  [64, 'سُورَةُ التَّغَابُنِ', 'At-Taghaabun', 'Mutual Disillusion', 'अत-तग़ाबुन', 18, 'Medinan', 'taghabun तग़ाबुन'],
  [65, 'سُورَةُ الطَّلَاقِ', 'At-Talaaq', 'Divorce', 'अत-तलाक़', 12, 'Medinan', 'talaq तलाक़'],
  [66, 'سُورَةُ التَّحْرِيمِ', 'At-Tahrim', 'The Prohibition', 'अत-तहरीम', 12, 'Medinan', 'tahreem tahrim तहरीम'],
  [67, 'سُورَةُ المُلْكِ', 'Al-Mulk', 'The Sovereignty', 'अल-मुल्क', 30, 'Meccan', 'mulk tabarakallaazi मुल्क'],
  [68, 'سُورَةُ القَلَمِ', 'Al-Qalam', 'The Pen', 'अल-क़लम', 52, 'Meccan', 'qalam kalam क़लम'],
  [69, 'سُورَةُ الحَاقَّةِ', 'Al-Haaqqa', 'The Reality', 'अल-हाक़्क़ा', 52, 'Meccan', 'haqqah हाक़्क़ा'],
  [70, 'سُورَةُ المَعَارِجِ', 'Al-Ma\'aarij', 'The Ascending Stairways', 'अल-मआरिज', 44, 'Meccan', 'maarij मआरिज'],
  [71, 'سُورَةُ نُوحٍ', 'Nooh', 'Noah', 'नूह', 28, 'Meccan', 'nuh nooh नूह'],
  [72, 'سُورَةُ الجِنِّ', 'Al-Jinn', 'The Jinn', 'अल-जिन्न', 28, 'Meccan', 'jin jinn जिन्न'],
  [73, 'سُورَةُ المُزَّمِّلِ', 'Al-Muzzammil', 'The Enshrouded One', 'अल-मुज़्ज़म्मिल', 20, 'Meccan', 'muzammil muzzammil मुज़्ज़म्मिल'],
  [74, 'سُورَةُ المُدَّثِّرِ', 'Al-Muddaththir', 'The Cloaked One', 'अल-मुद्दस्सिर', 56, 'Meccan', 'mudassir muddaththir मुद्दस्सिर'],
  [75, 'سُورَةُ القِيَامَةِ', 'Al-Qiyaama', 'The Resurrection', 'अल-क़ियामा', 40, 'Meccan', 'qiyamah qiyama क़ियामा'],
  [76, 'سُورَةُ الإِنْسَانِ', 'Al-Insaan', 'Man', 'अल-इंसान', 31, 'Medinan', 'dahr insan insaan इंसान'],
  [77, 'سُورَةُ المُرْسَلَاتِ', 'Al-Mursalaat', 'The Emissaries', 'अल-मुर्सलात', 50, 'Meccan', 'mursalat मुर्सलात'],
  [78, 'سُورَةُ النَّبَإِ', 'An-Naba', 'The Announcement', 'अन-नबा', 40, 'Meccan', 'naba amma नबा'],
  [79, 'سُورَةُ النَّازِعَاتِ', 'An-Naazi\'aat', 'Those who drag forth', 'अन-नाज़िआत', 46, 'Meccan', 'naziat नाज़िआत'],
  [80, 'سُورَةُ عَبَسَ', 'Abasa', 'He frowned', 'अबसा', 42, 'Meccan', 'abasa अबसा'],
  [81, 'سُورَةُ التَّكْوِيرِ', 'At-Takwir', 'The Overthrowing', 'अत-तकवीर', 29, 'Meccan', 'takwir तकवीर'],
  [82, 'سُورَةُ الإِنْفِطَارِ', 'Al-Infitaar', 'The Cleaving', 'अल-इंफ़ितार', 19, 'Meccan', 'infitar इंफ़ितार'],
  [83, 'سُورَةُ المُطَفِّفِينَ', 'Al-Mutaffifin', 'Defrauding', 'अल-मुतफ़्फ़िफ़ीन', 36, 'Meccan', 'mutaffifin मुतफ़्फ़िफ़ीन'],
  [84, 'سُورَةُ الإِنْشِقَاقِ', 'Al-Inshiqaaq', 'The Splitting Open', 'अल-इंशिक़ाक़', 25, 'Meccan', 'inshiqaq इंशिक़ाक़'],
  [85, 'سُورَةُ البُرُوجِ', 'Al-Burooj', 'The Constellations', 'अल-बुरूज', 22, 'Meccan', 'buruj burooj बुरूज'],
  [86, 'سُورَةُ الطَّارِقِ', 'At-Taariq', 'The Morning Star', 'अत-तारिक़', 17, 'Meccan', 'tariq taariq तारिक़'],
  [87, 'سُورَةُ الأَعْلَى', 'Al-A\'laa', 'The Most High', 'अल-आला', 19, 'Meccan', 'ala sabbihisma आला'],
  [88, 'سُورَةُ الغَاشِيَةِ', 'Al-Ghaashiya', 'The Overwhelming', 'अल-ग़ाशिया', 26, 'Meccan', 'ghashiyah ग़ाशिया'],
  [89, 'سُورَةُ الفَجْرِ', 'Al-Fajr', 'The Dawn', 'अल-फ़ज्र', 30, 'Meccan', 'fajr फ़ज्र'],
  [90, 'سُورَةُ البَلَدِ', 'Al-Balad', 'The City', 'अल-बलद', 20, 'Meccan', 'balad बलद'],
  [91, 'سُورَةُ الشَّمْسِ', 'Ash-Shams', 'The Sun', 'अश-शम्स', 15, 'Meccan', 'shams शम्स'],
  [92, 'سُورَةُ اللَّيْلِ', 'Al-Lail', 'The Night', 'अल-लैल', 21, 'Meccan', 'layl lail लैल'],
  [93, 'سُورَةُ الضُّحَى', 'Ad-Dhuhaa', 'The Morning Hours', 'अद-दुहा', 11, 'Meccan', 'zuha duha dhuha दुहा'],
  [94, 'سُورَةُ الشَّرْحِ', 'Ash-Sharh', 'The Consolation', 'अल-इनशिराह', 8, 'Meccan', 'alam nashrah inshirah sharh अलम नशरह'],
  [95, 'سُورَةُ التِّينِ', 'At-Tin', 'The Fig', 'अत-तीन', 8, 'Meccan', 'teen tin तीन'],
  [96, 'سُورَةُ العَلَقِ', 'Al-Alaq', 'The Clot', 'अल-अलक़', 19, 'Meccan', 'iqra alaq इक़रा अलक़'],
  [97, 'سُورَةُ القَدْرِ', 'Al-Qadr', 'The Power, Fate', 'अल-क़द्र', 5, 'Meccan', 'qadar qadr shab e qadr क़द्र'],
  [98, 'سُورَةُ البَيِّنَةِ', 'Al-Bayyina', 'The Evidence', 'अल-बय्यिना', 8, 'Medinan', 'bayyinah बय्यिना'],
  [99, 'سُورَةُ الزَّلْزَلَةِ', 'Az-Zalzala', 'The Earthquake', 'अज़-ज़लज़ला', 8, 'Medinan', 'zilzal zalzala ज़लज़ला'],
  [100, 'سُورَةُ العَادِيَاتِ', 'Al-Aadiyaat', 'The Chargers', 'अल-आदियात', 11, 'Meccan', 'adiyat आदियात'],
  [101, 'سُورَةُ القَارِعَةِ', 'Al-Qaari\'a', 'The Calamity', 'अल-क़ारिआ', 11, 'Meccan', 'qaria qaaria क़ारिआ'],
  [102, 'سُورَةُ التَّكَاثُرِ', 'At-Takaathur', 'Competition', 'अत-तकासुर', 8, 'Meccan', 'takasur takaathur तकासुर'],
  [103, 'سُورَةُ العَصْرِ', 'Al-Asr', 'The Declining Day', 'अल-अस्र', 3, 'Meccan', 'asr wal asr अस्र'],
  [104, 'سُورَةُ الهُمَزَةِ', 'Al-Humaza', 'The Traducer', 'अल-हुमज़ा', 9, 'Meccan', 'humazah हुमज़ा'],
  [105, 'سُورَةُ الفِيلِ', 'Al-Fil', 'The Elephant', 'अल-फ़ील', 5, 'Meccan', 'feel fil alam tara फ़ील'],
  [106, 'سُورَةُ قُرَيْشٍ', 'Quraish', 'Quraysh', 'क़ुरैश', 4, 'Meccan', 'quraish quresh क़ुरैश'],
  [107, 'سُورَةُ المَاعُونِ', 'Al-Maa\'un', 'Almsgiving', 'अल-माऊन', 7, 'Meccan', 'maun maaun माऊन'],
  [108, 'سُورَةُ الكَوْثَرِ', 'Al-Kawthar', 'Abundance', 'अल-कौसर', 3, 'Meccan', 'kausar kawthar कौसर'],
  [109, 'سُورَةُ الكَافِرُونَ', 'Al-Kaafiroon', 'The Disbelievers', 'अल-काफ़िरून', 6, 'Meccan', 'kafiroon kafirun क़ुल या अय्युहल काफ़िरून'],
  [110, 'سُورَةُ النَّصْرِ', 'An-Nasr', 'Divine Support', 'अन-नस्र', 3, 'Medinan', 'nasr नस्र'],
  [111, 'سُورَةُ المَسَدِ', 'Al-Masad', 'The Palm Fibre', 'अल-मसद', 5, 'Meccan', 'lahab masad tabbat लहब मसद'],
  [112, 'سُورَةُ الإِخْلَاصِ', 'Al-Ikhlaas', 'Sincerity', 'अल-इख़लास', 4, 'Meccan', 'ikhlas ikhlaas qul huwallah इख़लास'],
  [113, 'سُورَةُ الفَلَقِ', 'Al-Falaq', 'The Dawn', 'अल-फ़लक़', 5, 'Meccan', 'falaq फ़लक़'],
  [114, 'سُورَةُ النَّاسِ', 'An-Naas', 'Mankind', 'अन-नास', 6, 'Meccan', 'naas nas नास'],
];

export const QURAN_SURAH_CATALOG: QuranSurahMeta[] = RAW_SURAHS.map(
  ([
    number,
    name,
    englishName,
    englishNameTranslation,
    hindiName,
    numberOfAyahs,
    revelationType,
    aliases,
  ]) => ({
    number,
    name,
    englishName,
    englishNameTranslation,
    hindiName,
    numberOfAyahs,
    revelationType,
    aliases,
  })
);

export function getSurahMetaByNumber(
  surahNumber: number
): QuranSurahMeta | undefined {
  return QURAN_SURAH_CATALOG.find((s) => s.number === surahNumber);
}

function normalizeQuery(str: string): string {
  return str
    .toLowerCase()
    .replace(/['’\-_]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function searchSurahCatalog(rawQuery: string): QuranSurahMeta[] {
  const q = normalizeQuery(rawQuery);
  if (!q) return QURAN_SURAH_CATALOG;

  // Check if query is "surah:ayah" like "2:255" or "36:58"
  const colonMatch = q.match(/^(\d{1,3})\s*[:./]\s*(\d{1,3})$/);
  if (colonMatch) {
    const surahNum = Number(colonMatch[1]);
    const match = getSurahMetaByNumber(surahNum);
    return match ? [match] : [];
  }

  // Exact number match first
  if (/^\d{1,3}$/.test(q)) {
    const num = Number(q);
    const exact = QURAN_SURAH_CATALOG.filter((s) => s.number === num);
    const partial = QURAN_SURAH_CATALOG.filter(
      (s) => s.number !== num && String(s.number).includes(q)
    );
    return [...exact, ...partial].slice(0, 12);
  }

  const scored: Array<{ surah: QuranSurahMeta; score: number }> = [];
  for (const surah of QURAN_SURAH_CATALOG) {
    const en = normalizeQuery(surah.englishName);
    const enStripPrefix = en.replace(/^(al|ar|as|ash|at|az|ad|adh|an)\s*/, '');
    const tr = normalizeQuery(surah.englishNameTranslation);
    const hi = surah.hindiName.toLowerCase();
    const ar = surah.name;
    const al = normalizeQuery(surah.aliases || '');

    let score = 0;
    if (en === q || enStripPrefix === q || al.split(' ').includes(q)) {
      score = 100;
    } else if (en.startsWith(q) || enStripPrefix.startsWith(q) || hi.includes(q)) {
      score = 80;
    } else if (
      en.includes(q) ||
      tr.includes(q) ||
      ar.includes(rawQuery.trim()) ||
      al.includes(q)
    ) {
      score = 60;
    }

    if (score > 0) {
      scored.push({ surah, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.surah.number - b.surah.number);
  return scored.slice(0, 12).map((item) => item.surah);
}

export function searchQuickJumps(rawQuery: string): QuranQuickJumpItem[] {
  const q = normalizeQuery(rawQuery);
  if (!q) return [];
  return QURAN_QUICK_JUMPS.filter(
    (item) =>
      normalizeQuery(item.label).includes(q) ||
      normalizeQuery(item.keywords).includes(q)
  );
}
