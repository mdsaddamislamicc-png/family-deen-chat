export interface CountryDialOption {
  iso2: string;
  name: string;
  dialCode: string;
  flag: string;
  placeholder: string;
  subtitle?: string;
  aliases?: string[];
  pinned?: boolean;
}

export const PINNED_COUNTRY_CODES: readonly CountryDialOption[] = [
  {
    iso2: 'IN',
    name: 'India',
    dialCode: '+91',
    flag: '🇮🇳',
    placeholder: '98765 43210',
    subtitle: 'Default · Bharat',
    aliases: ['bharat', 'hindustan', 'delhi', 'mumbai', 'up', 'bihar', 'kolkata', 'hyderabad'],
    pinned: true,
  },
  {
    iso2: 'AE',
    name: 'United Arab Emirates',
    dialCode: '+971',
    flag: '🇦🇪',
    placeholder: '50 123 4567',
    subtitle: 'UAE · Dubai · Abu Dhabi · Sharjah',
    aliases: ['uae', 'dubai', 'abu dhabi', 'sharjah', 'ajman', 'emirates', 'ras al khaimah', 'fujairah'],
    pinned: true,
  },
  {
    iso2: 'KW',
    name: 'Kuwait',
    dialCode: '+965',
    flag: '🇰🇼',
    placeholder: '5012 3456',
    subtitle: 'Kuwait City · Salmiya',
    aliases: ['kuwait city', 'salmiya', 'hawalli', 'farwaniya', 'ahmadi'],
    pinned: true,
  },
  {
    iso2: 'SA',
    name: 'Saudi Arabia',
    dialCode: '+966',
    flag: '🇸🇦',
    placeholder: '50 123 4567',
    subtitle: 'KSA · Riyadh · Jeddah · Makkah · Madinah',
    aliases: ['ksa', 'saudi', 'riyadh', 'jeddah', 'makkah', 'mecca', 'madinah', 'medina', 'dammam', 'khobar'],
    pinned: true,
  },
  {
    iso2: 'QA',
    name: 'Qatar',
    dialCode: '+974',
    flag: '🇶🇦',
    placeholder: '5512 3456',
    subtitle: 'Doha',
    aliases: ['doha', 'wakrah', 'lusail'],
    pinned: true,
  },
  {
    iso2: 'OM',
    name: 'Oman',
    dialCode: '+968',
    flag: '🇴🇲',
    placeholder: '9212 3456',
    subtitle: 'Muscat · Salalah',
    aliases: ['muscat', 'salalah', 'sohar'],
    pinned: true,
  },
  {
    iso2: 'BH',
    name: 'Bahrain',
    dialCode: '+973',
    flag: '🇧🇭',
    placeholder: '3612 3456',
    subtitle: 'Manama',
    aliases: ['manama', 'muharraq', 'riffa'],
    pinned: true,
  },
];

export const DEFAULT_COUNTRY_CODE: CountryDialOption = PINNED_COUNTRY_CODES[0];

const OTHER_COUNTRY_CODES: readonly CountryDialOption[] = [
  { iso2: 'AF', name: 'Afghanistan', dialCode: '+93', flag: '🇦🇫', placeholder: '70 123 4567' },
  { iso2: 'AL', name: 'Albania', dialCode: '+355', flag: '🇦🇱', placeholder: '67 212 3456' },
  { iso2: 'DZ', name: 'Algeria', dialCode: '+213', flag: '🇩🇿', placeholder: '551 23 45 67' },
  { iso2: 'AD', name: 'Andorra', dialCode: '+376', flag: '🇦🇩', placeholder: '312 345' },
  { iso2: 'AO', name: 'Angola', dialCode: '+244', flag: '🇦🇴', placeholder: '923 123 456' },
  { iso2: 'AR', name: 'Argentina', dialCode: '+54', flag: '🇦🇷', placeholder: '9 11 2345 6789' },
  { iso2: 'AM', name: 'Armenia', dialCode: '+374', flag: '🇦🇲', placeholder: '77 123456' },
  { iso2: 'AU', name: 'Australia', dialCode: '+61', flag: '🇦🇺', placeholder: '412 345 678', aliases: ['sydney', 'melbourne'] },
  { iso2: 'AT', name: 'Austria', dialCode: '+43', flag: '🇦🇹', placeholder: '664 123456' },
  { iso2: 'AZ', name: 'Azerbaijan', dialCode: '+994', flag: '🇦🇿', placeholder: '40 123 45 67' },
  { iso2: 'BS', name: 'Bahamas', dialCode: '+1242', flag: '🇧🇸', placeholder: '359 1234' },
  { iso2: 'BD', name: 'Bangladesh', dialCode: '+880', flag: '🇧🇩', placeholder: '1812 345678', aliases: ['dhaka', 'chittagong'] },
  { iso2: 'BB', name: 'Barbados', dialCode: '+1246', flag: '🇧🇧', placeholder: '250 1234' },
  { iso2: 'BY', name: 'Belarus', dialCode: '+375', flag: '🇧🇾', placeholder: '29 491 1911' },
  { iso2: 'BE', name: 'Belgium', dialCode: '+32', flag: '🇧🇪', placeholder: '470 12 34 56' },
  { iso2: 'BZ', name: 'Belize', dialCode: '+501', flag: '🇧🇿', placeholder: '622 1234' },
  { iso2: 'BJ', name: 'Benin', dialCode: '+229', flag: '🇧🇯', placeholder: '90 01 12 34' },
  { iso2: 'BT', name: 'Bhutan', dialCode: '+975', flag: '🇧🇹', placeholder: '17 12 34 56' },
  { iso2: 'BO', name: 'Bolivia', dialCode: '+591', flag: '🇧🇴', placeholder: '71234567' },
  { iso2: 'BA', name: 'Bosnia & Herzegovina', dialCode: '+387', flag: '🇧🇦', placeholder: '61 123 456' },
  { iso2: 'BW', name: 'Botswana', dialCode: '+267', flag: '🇧🇼', placeholder: '71 123 456' },
  { iso2: 'BR', name: 'Brazil', dialCode: '+55', flag: '🇧🇷', placeholder: '11 96123 4567' },
  { iso2: 'BN', name: 'Brunei', dialCode: '+673', flag: '🇧🇳', placeholder: '712 3456' },
  { iso2: 'BG', name: 'Bulgaria', dialCode: '+359', flag: '🇧🇬', placeholder: '48 123 456' },
  { iso2: 'BF', name: 'Burkina Faso', dialCode: '+226', flag: '🇧🇫', placeholder: '70 12 34 56' },
  { iso2: 'BI', name: 'Burundi', dialCode: '+257', flag: '🇧🇮', placeholder: '79 56 12 34' },
  { iso2: 'KH', name: 'Cambodia', dialCode: '+855', flag: '🇰🇭', placeholder: '91 234 567' },
  { iso2: 'CM', name: 'Cameroon', dialCode: '+237', flag: '🇨🇲', placeholder: '6 71 23 45 67' },
  { iso2: 'CA', name: 'Canada', dialCode: '+1', flag: '🇨🇦', placeholder: '416 555 0192', aliases: ['toronto', 'vancouver', 'montreal'] },
  { iso2: 'CV', name: 'Cape Verde', dialCode: '+238', flag: '🇨🇻', placeholder: '991 12 34' },
  { iso2: 'CF', name: 'Central African Republic', dialCode: '+236', flag: '🇨🇫', placeholder: '70 01 23 45' },
  { iso2: 'TD', name: 'Chad', dialCode: '+235', flag: '🇹🇩', placeholder: '63 01 23 45' },
  { iso2: 'CL', name: 'Chile', dialCode: '+56', flag: '🇨🇱', placeholder: '9 6123 4567' },
  { iso2: 'CN', name: 'China', dialCode: '+86', flag: '🇨🇳', placeholder: '131 2345 6789' },
  { iso2: 'CO', name: 'Colombia', dialCode: '+57', flag: '🇨🇴', placeholder: '321 1234567' },
  { iso2: 'KM', name: 'Comoros', dialCode: '+269', flag: '🇰🇲', placeholder: '321 23 45' },
  { iso2: 'CG', name: 'Congo', dialCode: '+242', flag: '🇨🇬', placeholder: '06 123 4567' },
  { iso2: 'CD', name: 'Congo (DRC)', dialCode: '+243', flag: '🇨🇩', placeholder: '991 234 567' },
  { iso2: 'CR', name: 'Costa Rica', dialCode: '+506', flag: '🇨🇷', placeholder: '8312 3456' },
  { iso2: 'HR', name: 'Croatia', dialCode: '+385', flag: '🇭🇷', placeholder: '91 234 5678' },
  { iso2: 'CU', name: 'Cuba', dialCode: '+53', flag: '🇨🇺', placeholder: '5 1234567' },
  { iso2: 'CY', name: 'Cyprus', dialCode: '+357', flag: '🇨🇾', placeholder: '96 123456' },
  { iso2: 'CZ', name: 'Czechia', dialCode: '+420', flag: '🇨🇿', placeholder: '601 123 456', aliases: ['czech republic'] },
  { iso2: 'DK', name: 'Denmark', dialCode: '+45', flag: '🇩🇰', placeholder: '32 12 34 56' },
  { iso2: 'DJ', name: 'Djibouti', dialCode: '+253', flag: '🇩🇯', placeholder: '77 83 10 01' },
  { iso2: 'DO', name: 'Dominican Republic', dialCode: '+1809', flag: '🇩🇴', placeholder: '234 5678' },
  { iso2: 'EC', name: 'Ecuador', dialCode: '+593', flag: '🇪🇨', placeholder: '99 123 4567' },
  { iso2: 'EG', name: 'Egypt', dialCode: '+20', flag: '🇪🇬', placeholder: '100 123 4567', aliases: ['cairo', 'misr', 'alexandria'] },
  { iso2: 'SV', name: 'El Salvador', dialCode: '+503', flag: '🇸🇻', placeholder: '7012 3456' },
  { iso2: 'GQ', name: 'Equatorial Guinea', dialCode: '+240', flag: '🇬🇶', placeholder: '222 123 456' },
  { iso2: 'ER', name: 'Eritrea', dialCode: '+291', flag: '🇪🇷', placeholder: '7 123 456' },
  { iso2: 'EE', name: 'Estonia', dialCode: '+372', flag: '🇪🇪', placeholder: '5123 4567' },
  { iso2: 'SZ', name: 'Eswatini', dialCode: '+268', flag: '🇸🇿', placeholder: '7612 3456' },
  { iso2: 'ET', name: 'Ethiopia', dialCode: '+251', flag: '🇪🇹', placeholder: '91 123 4567' },
  { iso2: 'FJ', name: 'Fiji', dialCode: '+679', flag: '🇫🇯', placeholder: '701 2345' },
  { iso2: 'FI', name: 'Finland', dialCode: '+358', flag: '🇫🇮', placeholder: '41 2345678' },
  { iso2: 'FR', name: 'France', dialCode: '+33', flag: '🇫🇷', placeholder: '6 12 34 56 78', aliases: ['paris'] },
  { iso2: 'GA', name: 'Gabon', dialCode: '+241', flag: '🇬🇦', placeholder: '06 03 12 34' },
  { iso2: 'GM', name: 'Gambia', dialCode: '+220', flag: '🇬🇲', placeholder: '301 2345' },
  { iso2: 'GE', name: 'Georgia', dialCode: '+995', flag: '🇬🇪', placeholder: '555 12 34 56' },
  { iso2: 'DE', name: 'Germany', dialCode: '+49', flag: '🇩🇪', placeholder: '151 23456789', aliases: ['berlin', 'munich'] },
  { iso2: 'GH', name: 'Ghana', dialCode: '+233', flag: '🇬🇭', placeholder: '23 123 4567' },
  { iso2: 'GR', name: 'Greece', dialCode: '+30', flag: '🇬🇷', placeholder: '691 234 5678' },
  { iso2: 'GT', name: 'Guatemala', dialCode: '+502', flag: '🇬🇹', placeholder: '5123 4567' },
  { iso2: 'GN', name: 'Guinea', dialCode: '+224', flag: '🇬🇳', placeholder: '601 12 34 56' },
  { iso2: 'GY', name: 'Guyana', dialCode: '+592', flag: '🇬🇾', placeholder: '609 1234' },
  { iso2: 'HT', name: 'Haiti', dialCode: '+509', flag: '🇭🇹', placeholder: '34 10 1234' },
  { iso2: 'HN', name: 'Honduras', dialCode: '+504', flag: '🇭🇳', placeholder: '9123 4567' },
  { iso2: 'HK', name: 'Hong Kong', dialCode: '+852', flag: '🇭🇰', placeholder: '5123 4567' },
  { iso2: 'HU', name: 'Hungary', dialCode: '+36', flag: '🇭🇺', placeholder: '20 123 4567' },
  { iso2: 'IS', name: 'Iceland', dialCode: '+354', flag: '🇮🇸', placeholder: '611 1234' },
  { iso2: 'ID', name: 'Indonesia', dialCode: '+62', flag: '🇮🇩', placeholder: '812 345 678', aliases: ['jakarta'] },
  { iso2: 'IR', name: 'Iran', dialCode: '+98', flag: '🇮🇷', placeholder: '912 345 6789' },
  { iso2: 'IQ', name: 'Iraq', dialCode: '+964', flag: '🇮🇶', placeholder: '791 234 5678', aliases: ['baghdad'] },
  { iso2: 'IE', name: 'Ireland', dialCode: '+353', flag: '🇮🇪', placeholder: '85 012 3456', aliases: ['dublin'] },
  { iso2: 'IT', name: 'Italy', dialCode: '+39', flag: '🇮🇹', placeholder: '312 345 6789', aliases: ['rome', 'milan'] },
  { iso2: 'CI', name: 'Ivory Coast', dialCode: '+225', flag: '🇨🇮', placeholder: '01 23 45 67' },
  { iso2: 'JM', name: 'Jamaica', dialCode: '+1876', flag: '🇯🇲', placeholder: '210 1234' },
  { iso2: 'JP', name: 'Japan', dialCode: '+81', flag: '🇯🇵', placeholder: '90 1234 5678', aliases: ['tokyo'] },
  { iso2: 'JO', name: 'Jordan', dialCode: '+962', flag: '🇯🇴', placeholder: '7 9012 3456', aliases: ['amman'] },
  { iso2: 'KZ', name: 'Kazakhstan', dialCode: '+7', flag: '🇰🇿', placeholder: '771 000 9998' },
  { iso2: 'KE', name: 'Kenya', dialCode: '+254', flag: '🇰🇪', placeholder: '712 123456', aliases: ['nairobi'] },
  { iso2: 'XK', name: 'Kosovo', dialCode: '+383', flag: '🇽🇰', placeholder: '43 201 234' },
  { iso2: 'KG', name: 'Kyrgyzstan', dialCode: '+996', flag: '🇰🇬', placeholder: '700 123 456' },
  { iso2: 'LA', name: 'Laos', dialCode: '+856', flag: '🇱🇦', placeholder: '20 23 123 456' },
  { iso2: 'LV', name: 'Latvia', dialCode: '+371', flag: '🇱🇻', placeholder: '21 234 567' },
  { iso2: 'LB', name: 'Lebanon', dialCode: '+961', flag: '🇱🇧', placeholder: '71 123 456', aliases: ['beirut'] },
  { iso2: 'LS', name: 'Lesotho', dialCode: '+266', flag: '🇱🇸', placeholder: '5012 3456' },
  { iso2: 'LR', name: 'Liberia', dialCode: '+231', flag: '🇱🇷', placeholder: '77 012 3456' },
  { iso2: 'LY', name: 'Libya', dialCode: '+218', flag: '🇱🇾', placeholder: '91 2345678' },
  { iso2: 'LI', name: 'Liechtenstein', dialCode: '+423', flag: '🇱🇮', placeholder: '660 234 567' },
  { iso2: 'LT', name: 'Lithuania', dialCode: '+370', flag: '🇱🇹', placeholder: '612 34567' },
  { iso2: 'LU', name: 'Luxembourg', dialCode: '+352', flag: '🇱🇺', placeholder: '628 123 456' },
  { iso2: 'MO', name: 'Macau', dialCode: '+853', flag: '🇲🇴', placeholder: '6612 3456' },
  { iso2: 'MG', name: 'Madagascar', dialCode: '+261', flag: '🇲🇬', placeholder: '32 12 345 67' },
  { iso2: 'MW', name: 'Malawi', dialCode: '+265', flag: '🇲🇼', placeholder: '991 23 45 67' },
  { iso2: 'MY', name: 'Malaysia', dialCode: '+60', flag: '🇲🇾', placeholder: '12 345 6789', aliases: ['kuala lumpur', 'kl'] },
  { iso2: 'MV', name: 'Maldives', dialCode: '+960', flag: '🇲🇻', placeholder: '771 2345' },
  { iso2: 'ML', name: 'Mali', dialCode: '+223', flag: '🇲🇱', placeholder: '65 01 23 45' },
  { iso2: 'MT', name: 'Malta', dialCode: '+356', flag: '🇲🇹', placeholder: '9696 1234' },
  { iso2: 'MR', name: 'Mauritania', dialCode: '+222', flag: '🇲🇷', placeholder: '22 12 34 56' },
  { iso2: 'MU', name: 'Mauritius', dialCode: '+230', flag: '🇲🇺', placeholder: '5251 2345' },
  { iso2: 'MX', name: 'Mexico', dialCode: '+52', flag: '🇲🇽', placeholder: '1 222 123 4567' },
  { iso2: 'MD', name: 'Moldova', dialCode: '+373', flag: '🇲🇩', placeholder: '621 12 345' },
  { iso2: 'MC', name: 'Monaco', dialCode: '+377', flag: '🇲🇨', placeholder: '6 12 34 56 78' },
  { iso2: 'MN', name: 'Mongolia', dialCode: '+976', flag: '🇲🇳', placeholder: '8812 3456' },
  { iso2: 'ME', name: 'Montenegro', dialCode: '+382', flag: '🇲🇪', placeholder: '67 622 901' },
  { iso2: 'MA', name: 'Morocco', dialCode: '+212', flag: '🇲🇦', placeholder: '650 123456' },
  { iso2: 'MZ', name: 'Mozambique', dialCode: '+258', flag: '🇲🇿', placeholder: '82 123 4567' },
  { iso2: 'MM', name: 'Myanmar', dialCode: '+95', flag: '🇲🇲', placeholder: '9 212 3456' },
  { iso2: 'NA', name: 'Namibia', dialCode: '+264', flag: '🇳🇦', placeholder: '81 123 4567' },
  { iso2: 'NP', name: 'Nepal', dialCode: '+977', flag: '🇳🇵', placeholder: '984 1234567', aliases: ['kathmandu'] },
  { iso2: 'NL', name: 'Netherlands', dialCode: '+31', flag: '🇳🇱', placeholder: '6 12345678', aliases: ['holland', 'amsterdam'] },
  { iso2: 'NZ', name: 'New Zealand', dialCode: '+64', flag: '🇳🇿', placeholder: '21 123 4567', aliases: ['auckland'] },
  { iso2: 'NI', name: 'Nicaragua', dialCode: '+505', flag: '🇳🇮', placeholder: '8123 4567' },
  { iso2: 'NE', name: 'Niger', dialCode: '+227', flag: '🇳🇪', placeholder: '93 12 34 56' },
  { iso2: 'NG', name: 'Nigeria', dialCode: '+234', flag: '🇳🇬', placeholder: '802 123 4567', aliases: ['lagos'] },
  { iso2: 'MK', name: 'North Macedonia', dialCode: '+389', flag: '🇲🇰', placeholder: '72 345 678' },
  { iso2: 'NO', name: 'Norway', dialCode: '+47', flag: '🇳🇴', placeholder: '406 12 345' },
  { iso2: 'PK', name: 'Pakistan', dialCode: '+92', flag: '🇵🇰', placeholder: '301 2345678', aliases: ['karachi', 'lahore', 'islamabad'] },
  { iso2: 'PS', name: 'Palestine', dialCode: '+970', flag: '🇵🇸', placeholder: '599 123 456' },
  { iso2: 'PA', name: 'Panama', dialCode: '+507', flag: '🇵🇦', placeholder: '6123 4567' },
  { iso2: 'PG', name: 'Papua New Guinea', dialCode: '+675', flag: '🇵🇬', placeholder: '7012 3456' },
  { iso2: 'PY', name: 'Paraguay', dialCode: '+595', flag: '🇵🇾', placeholder: '961 456789' },
  { iso2: 'PE', name: 'Peru', dialCode: '+51', flag: '🇵🇪', placeholder: '912 345 678' },
  { iso2: 'PH', name: 'Philippines', dialCode: '+63', flag: '🇵🇭', placeholder: '905 123 4567', aliases: ['manila'] },
  { iso2: 'PL', name: 'Poland', dialCode: '+48', flag: '🇵🇱', placeholder: '512 345 678' },
  { iso2: 'PT', name: 'Portugal', dialCode: '+351', flag: '🇵🇹', placeholder: '912 345 678' },
  { iso2: 'PR', name: 'Puerto Rico', dialCode: '+1787', flag: '🇵🇷', placeholder: '234 5678' },
  { iso2: 'RO', name: 'Romania', dialCode: '+40', flag: '🇷🇴', placeholder: '712 034 568' },
  { iso2: 'RU', name: 'Russia', dialCode: '+7', flag: '🇷🇺', placeholder: '912 345 67 89', aliases: ['moscow'] },
  { iso2: 'RW', name: 'Rwanda', dialCode: '+250', flag: '🇷🇼', placeholder: '720 123 456' },
  { iso2: 'SN', name: 'Senegal', dialCode: '+221', flag: '🇸🇳', placeholder: '70 123 45 67' },
  { iso2: 'RS', name: 'Serbia', dialCode: '+381', flag: '🇷🇸', placeholder: '60 1234567' },
  { iso2: 'SC', name: 'Seychelles', dialCode: '+248', flag: '🇸🇨', placeholder: '2 510 123' },
  { iso2: 'SL', name: 'Sierra Leone', dialCode: '+232', flag: '🇸🇱', placeholder: '25 123456' },
  { iso2: 'SG', name: 'Singapore', dialCode: '+65', flag: '🇸🇬', placeholder: '8123 4567' },
  { iso2: 'SK', name: 'Slovakia', dialCode: '+421', flag: '🇸🇰', placeholder: '912 123 456' },
  { iso2: 'SI', name: 'Slovenia', dialCode: '+386', flag: '🇸🇮', placeholder: '31 234 567' },
  { iso2: 'SO', name: 'Somalia', dialCode: '+252', flag: '🇸🇴', placeholder: '7 1123456' },
  { iso2: 'ZA', name: 'South Africa', dialCode: '+27', flag: '🇿🇦', placeholder: '71 123 4567' },
  { iso2: 'KR', name: 'South Korea', dialCode: '+82', flag: '🇰🇷', placeholder: '10 2000 0000', aliases: ['seoul'] },
  { iso2: 'SS', name: 'South Sudan', dialCode: '+211', flag: '🇸🇸', placeholder: '977 123 456' },
  { iso2: 'ES', name: 'Spain', dialCode: '+34', flag: '🇪🇸', placeholder: '612 34 56 78', aliases: ['madrid', 'barcelona'] },
  { iso2: 'LK', name: 'Sri Lanka', dialCode: '+94', flag: '🇱🇰', placeholder: '71 234 5678', aliases: ['colombo'] },
  { iso2: 'SD', name: 'Sudan', dialCode: '+249', flag: '🇸🇩', placeholder: '91 123 1234' },
  { iso2: 'SR', name: 'Suriname', dialCode: '+597', flag: '🇸🇷', placeholder: '741 2345' },
  { iso2: 'SE', name: 'Sweden', dialCode: '+46', flag: '🇸🇪', placeholder: '70 123 45 67' },
  { iso2: 'CH', name: 'Switzerland', dialCode: '+41', flag: '🇨🇭', placeholder: '78 123 45 67' },
  { iso2: 'SY', name: 'Syria', dialCode: '+963', flag: '🇸🇾', placeholder: '944 567 890' },
  { iso2: 'TW', name: 'Taiwan', dialCode: '+886', flag: '🇹🇼', placeholder: '912 345 678' },
  { iso2: 'TJ', name: 'Tajikistan', dialCode: '+992', flag: '🇹🇯', placeholder: '917 12 3456' },
  { iso2: 'TZ', name: 'Tanzania', dialCode: '+255', flag: '🇹🇿', placeholder: '621 234 567' },
  { iso2: 'TH', name: 'Thailand', dialCode: '+66', flag: '🇹🇭', placeholder: '81 234 5678', aliases: ['bangkok'] },
  { iso2: 'TG', name: 'Togo', dialCode: '+228', flag: '🇹🇬', placeholder: '90 11 23 45' },
  { iso2: 'TT', name: 'Trinidad & Tobago', dialCode: '+1868', flag: '🇹🇹', placeholder: '291 1234' },
  { iso2: 'TN', name: 'Tunisia', dialCode: '+216', flag: '🇹🇳', placeholder: '20 123 456' },
  { iso2: 'TR', name: 'Turkey', dialCode: '+90', flag: '🇹🇷', placeholder: '501 234 56 78', aliases: ['turkiye', 'istanbul', 'ankara'] },
  { iso2: 'TM', name: 'Turkmenistan', dialCode: '+993', flag: '🇹🇲', placeholder: '66 123456' },
  { iso2: 'UG', name: 'Uganda', dialCode: '+256', flag: '🇺🇬', placeholder: '712 345678' },
  { iso2: 'UA', name: 'Ukraine', dialCode: '+380', flag: '🇺🇦', placeholder: '50 123 4567' },
  { iso2: 'GB', name: 'United Kingdom', dialCode: '+44', flag: '🇬🇧', placeholder: '7400 123456', aliases: ['uk', 'britain', 'england', 'london'] },
  { iso2: 'US', name: 'United States', dialCode: '+1', flag: '🇺🇸', placeholder: '201 555 0123', aliases: ['usa', 'america', 'new york'] },
  { iso2: 'UY', name: 'Uruguay', dialCode: '+598', flag: '🇺🇾', placeholder: '94 231 234' },
  { iso2: 'UZ', name: 'Uzbekistan', dialCode: '+998', flag: '🇺🇿', placeholder: '91 234 56 78' },
  { iso2: 'VE', name: 'Venezuela', dialCode: '+58', flag: '🇻🇪', placeholder: '412 1234567' },
  { iso2: 'VN', name: 'Vietnam', dialCode: '+84', flag: '🇻🇳', placeholder: '91 234 56 78' },
  { iso2: 'YE', name: 'Yemen', dialCode: '+967', flag: '🇾🇪', placeholder: '712 345 678' },
  { iso2: 'ZM', name: 'Zambia', dialCode: '+260', flag: '🇿🇲', placeholder: '95 5123456' },
  { iso2: 'ZW', name: 'Zimbabwe', dialCode: '+263', flag: '🇿🇼', placeholder: '71 234 5678' },
];

export const ALL_COUNTRY_CODES: readonly CountryDialOption[] = [
  ...PINNED_COUNTRY_CODES,
  ...OTHER_COUNTRY_CODES,
];

export const NON_PINNED_COUNTRY_CODES: readonly CountryDialOption[] =
  OTHER_COUNTRY_CODES;

// Longest dialCode first so +971 / +1876 match before +9 / +1; pinned & US preferred on ties.
const DIAL_LOOKUP_ORDER: readonly CountryDialOption[] = [...ALL_COUNTRY_CODES].sort(
  (a, b) => {
    const lenDiff = b.dialCode.length - a.dialCode.length;
    if (lenDiff !== 0) return lenDiff;
    if (a.pinned && !b.pinned) return -1;
    if (!a.pinned && b.pinned) return 1;
    if (a.iso2 === 'US') return -1;
    if (b.iso2 === 'US') return 1;
    return 0;
  }
);

export function filterCountryDialOptions(query: string): CountryDialOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...ALL_COUNTRY_CODES];
  const digitsOnly = q.replace(/[^\d]/g, '');

  const scored: Array<{ item: CountryDialOption; score: number }> = [];
  for (const item of ALL_COUNTRY_CODES) {
    const nameLower = item.name.toLowerCase();
    const isoLower = item.iso2.toLowerCase();
    const dialClean = item.dialCode.slice(1);
    const subtitleLower = (item.subtitle || '').toLowerCase();
    const aliases = item.aliases || [];

    let score = 0;
    if (item.dialCode === q || (digitsOnly && dialClean === digitsOnly)) {
      score = 100;
    } else if (isoLower === q || nameLower === q || aliases.some((a) => a === q)) {
      score = 95;
    } else if (digitsOnly && dialClean.startsWith(digitsOnly)) {
      score = 80;
    } else if (nameLower.startsWith(q) || aliases.some((a) => a.startsWith(q))) {
      score = 75;
    } else if (
      nameLower.includes(q) ||
      subtitleLower.includes(q) ||
      aliases.some((a) => a.includes(q)) ||
      (digitsOnly && dialClean.includes(digitsOnly))
    ) {
      score = 50;
    }

    if (score > 0) {
      if (item.pinned) score += 8;
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
  return scored.map((entry) => entry.item);
}

/**
 * Splits a raw international or local phone number (e.g. from Android SIM hint or paste)
 * into a matching CountryDialOption and clean local digits.
 */
export function splitInternationalPhone(
  rawPhone: string,
  fallbackCountry: CountryDialOption = DEFAULT_COUNTRY_CODE
): { country: CountryDialOption; localNumber: string; matchedCode: boolean } {
  const trimmed = (rawPhone || '').trim();
  if (!trimmed) {
    return { country: fallbackCountry, localNumber: '', matchedCode: false };
  }

  let compact = trimmed.replace(/[^\d+]/g, '');
  if (compact.startsWith('00') && compact.length > 6) {
    compact = `+${compact.slice(2)}`;
  }

  if (compact.startsWith('+')) {
    for (const option of DIAL_LOOKUP_ORDER) {
      if (compact.startsWith(option.dialCode)) {
        const rest = compact.slice(option.dialCode.length).replace(/^0+/, '');
        return {
          country: option,
          localNumber: rest.slice(0, 15),
          matchedCode: true,
        };
      }
    }
    return {
      country: fallbackCountry,
      localNumber: compact.replace(/^\+/, '').slice(0, 15),
      matchedCode: false,
    };
  }

  // Some SIM providers return country code without leading '+' (e.g. 919876543210 or 971501234567)
  if (compact.length >= 11) {
    for (const pinned of PINNED_COUNTRY_CODES) {
      const codeDigits = pinned.dialCode.slice(1);
      if (compact.startsWith(codeDigits)) {
        const rest = compact.slice(codeDigits.length);
        if (rest.length >= 7 && rest.length <= 11) {
          return {
            country: pinned,
            localNumber: rest,
            matchedCode: true,
          };
        }
      }
    }
  }

  // Strip a single trunk leading zero on local numbers (e.g. 09876543210 -> 9876543210, 0501234567 -> 501234567)
  const localClean = compact.replace(/^0+(?=\d{6,})/, '').slice(0, 15);
  return {
    country: fallbackCountry,
    localNumber: localClean,
    matchedCode: false,
  };
}

export function formatCombinedPhoneForSave(
  country: CountryDialOption,
  rawLocal: string
): string | null {
  const trimmed = (rawLocal || '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('+') || trimmed.startsWith('00')) {
    const split = splitInternationalPhone(trimmed, country);
    if (!split.localNumber) return null;
    return `${split.country.dialCode} ${split.localNumber}`;
  }

  const digits = trimmed.replace(/\D/g, '').replace(/^0+(?=\d{6,})/, '');
  if (!digits) return null;
  return `${country.dialCode} ${digits.slice(0, 15)}`;
}
