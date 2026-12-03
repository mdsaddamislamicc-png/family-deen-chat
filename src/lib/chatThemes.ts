export type ChatWallpaperId =
  | 'masjid_emerald'
  | 'tahajjud_dark'
  | 'madinah_paper'
  | 'fajr_teal'
  | 'haramain_midnight'
  | 'safa_pastel';

export interface ChatThemeConfig {
  id: ChatWallpaperId;
  label: string;
  subtitle: string;
  modeBadgeLabel: 'Light' | 'Paper' | 'Night' | 'Luxury Dark';
  isDark: boolean;
  wallpaperClass: string;
  // Swatch classes for picker preview cards (pure Tailwind, no inline styles)
  previewHeaderBgClass: string;
  previewHeaderAccentDotClass: string;
  previewDatePillClass: string;
  previewModePillClass: string;
  // Full-app shell, top header, dropdown, sidebar & mobile nav tokens
  appShellBgClass: string;
  appShellTextClass: string;
  topHeaderBgClass: string;
  topHeaderBorderClass: string;
  topHeaderBrandBadgeClass: string;
  topHeaderTitleClass: string;
  topHeaderSubtextClass: string;
  topHeaderBtnHoverClass: string;
  dropdownBgClass: string;
  dropdownHeaderBgClass: string;
  dropdownBorderClass: string;
  dropdownItemTextClass: string;
  dropdownItemHoverClass: string;
  sidebarPanelClass: string;
  sidebarSectionBorderClass: string;
  sidebarTabTrackClass: string;
  sidebarActiveTabClass: string;
  sidebarInactiveTabClass: string;
  sidebarSearchClass: string;
  sidebarRowActiveClass: string;
  sidebarRowHoverClass: string;
  sidebarDividerClass: string;
  sidebarMutedTextClass: string;
  sidebarPrimaryTextClass: string;
  bottomNavClass: string;
  bottomNavActiveClass: string;
  bottomNavInactiveClass: string;
  accentSolidBtnClass: string;
  accentPillClass: string;
  modalSurfaceClass: string;
  modalBodyBgClass: string;
  // ChatWindow surface & popover tokens
  floatingSurfaceClass: string;
  floatingBorderClass: string;
  floatingHoverClass: string;
  replyQuoteCardClass: string;
  // Live ChatWindow tokens
  containerBorderClass: string;
  headerBgClass: string;
  headerBorderClass: string;
  headerTitleClass: string;
  headerSubtextClass: string;
  headerAccentTextClass: string;
  headerIconHoverClass: string;
  headerShieldBtnClass: string;
  datePillClass: string;
  bismillahPillClass: string;
  emptyTitleClass: string;
  emptyBodyClass: string;
  outgoingBubbleClass: string;
  incomingBubbleClass: string;
  outgoingQuoteClass: string;
  outgoingQuoteAuthorClass: string;
  incomingQuoteClass: string;
  incomingQuoteAuthorClass: string;
  outgoingPdfCardClass: string;
  outgoingPdfBadgeBtnClass: string;
  incomingPdfCardClass: string;
  incomingPdfSubtextClass: string;
  incomingPdfBadgeBtnClass: string;
  outgoingTimestampClass: string;
  incomingTimestampClass: string;
  outgoingTranslateBtnClass: string;
  incomingTranslateBtnClass: string;
  outgoingLinkClass: string;
  incomingLinkClass: string;
  outgoingReadMoreClass: string;
  incomingReadMoreClass: string;
  outgoingDividerBorderClass: string;
  incomingDividerBorderClass: string;
  reactionBadgeInactiveClass: string;
  selectionHighlightClass: string;
  composerBarClass: string;
  composerInputPillClass: string;
  composerTextareaClass: string;
  composerIconBtnClass: string;
  composerSendBtnClass: string;
  accentBgClass: string;
}

export const APP_UI_THEMES: ChatThemeConfig[] = [
  {
    id: 'masjid_emerald',
    label: 'Masjid Emerald',
    subtitle: 'Classic light mint-paper with deep emerald bubbles',
    modeBadgeLabel: 'Light',
    isDark: false,
    wallpaperClass: 'chat-theme-masjid-emerald',
    previewHeaderBgClass: 'bg-white border-b border-[#DCE8E1]',
    previewHeaderAccentDotClass: 'bg-[#0F5149]',
    previewDatePillClass: 'bg-white/95 text-[#334E44] border border-[#DCE8E1]',
    previewModePillClass: 'bg-[#EEF5F1] text-[#0F5149] border border-[#DCE8E1]',
    appShellBgClass: 'bg-[#F2F6F3]',
    appShellTextClass: 'text-[#14241E]',
    topHeaderBgClass: 'bg-white/95 backdrop-blur-md',
    topHeaderBorderClass: 'border-[#DCE8E1]',
    topHeaderBrandBadgeClass: 'bg-[#0F5149] text-white',
    topHeaderTitleClass: 'text-[#14241E]',
    topHeaderSubtextClass: 'text-[#486258]',
    topHeaderBtnHoverClass: 'text-[#0F5149] hover:bg-[#EDF5F0]',
    dropdownBgClass: 'bg-white',
    dropdownHeaderBgClass: 'bg-[#F2F6F3]',
    dropdownBorderClass: 'border-[#DCE8E1]',
    dropdownItemTextClass: 'text-[#14241E]',
    dropdownItemHoverClass: 'hover:bg-[#EDF5F0]',
    sidebarPanelClass: 'bg-white lg:border-[#DCE8E1]',
    sidebarSectionBorderClass: 'border-[#DCE8E1]',
    sidebarTabTrackClass: 'bg-[#EDF5F0]',
    sidebarActiveTabClass: 'bg-white text-[#14241E] shadow-xs',
    sidebarInactiveTabClass: 'text-[#486258] hover:text-[#14241E]',
    sidebarSearchClass:
      'border-[#DCE8E1] bg-[#F2F6F3] text-[#14241E] placeholder:text-[#486258]/75 focus:border-[#0F5149] focus:bg-white',
    sidebarRowActiveClass: 'bg-[#EAF3EE]',
    sidebarRowHoverClass: 'hover:bg-[#F5F9F6]',
    sidebarDividerClass: 'divide-[#DCE8E1]/75',
    sidebarMutedTextClass: 'text-[#486258]',
    sidebarPrimaryTextClass: 'text-[#14241E]',
    bottomNavClass: 'bg-white/95 backdrop-blur-md border-[#DCE8E1]',
    bottomNavActiveClass: 'text-[#0F5149]',
    bottomNavInactiveClass: 'text-[#486258] hover:text-[#0F5149]',
    accentSolidBtnClass: 'bg-[#0F5149] hover:bg-[#0B3D37] text-white',
    accentPillClass: 'border-[#0F5149]/30 bg-[#EDF5F0] text-[#0F5149]',
    modalSurfaceClass: 'bg-white border-[#DCE8E1]',
    modalBodyBgClass: 'bg-[#F2F6F3]',
    floatingSurfaceClass: 'bg-white text-[#14241E]',
    floatingBorderClass: 'border-[#DCE8E1]',
    floatingHoverClass: 'hover:bg-[#EDF5F0]',
    replyQuoteCardClass:
      'bg-white border-[#DCE8E1] border-l-[#0F5149] text-[#14241E]',
    containerBorderClass: 'bg-white lg:border-[#DCE8E1]',
    headerBgClass: 'bg-white',
    headerBorderClass: 'border-[#DCE8E1]',
    headerTitleClass: 'text-[#14241E]',
    headerSubtextClass: 'text-[#486258]',
    headerAccentTextClass: 'text-[#0F5149]',
    headerIconHoverClass: 'text-[#0F5149] hover:bg-[#EDF5F0]',
    headerShieldBtnClass:
      'border-[#DCE8E1] bg-[#F2F6F3] hover:bg-[#E5EFE9] text-[#0F5149]',
    datePillClass: 'bg-white/95 border-[#DCE8E1] text-[#334E44]',
    bismillahPillClass: 'bg-white/95 border-[#DCE8E1] text-[#334E44]',
    emptyTitleClass: 'text-[#14241E]',
    emptyBodyClass: 'text-[#486258]',
    outgoingBubbleClass: 'bg-[#0F5149] text-white rounded-br-sm',
    incomingBubbleClass:
      'bg-white border border-[#DCE8E1] text-[#14241E] rounded-bl-sm',
    outgoingQuoteClass: 'bg-black/15 border-white/80 text-white/95',
    outgoingQuoteAuthorClass: 'text-[#DCFCE7]',
    incomingQuoteClass: 'bg-[#F2F6F3] border-[#0F5149] text-[#14241E]',
    incomingQuoteAuthorClass: 'text-[#0F5149]',
    outgoingPdfCardClass:
      'bg-black/15 hover:bg-black/20 border border-white/15 text-white',
    outgoingPdfBadgeBtnClass: 'bg-white/15 text-white',
    incomingPdfCardClass:
      'bg-[#F2F6F3] hover:bg-[#E7F0EA] border border-[#DCE8E1] text-[#14241E]',
    incomingPdfSubtextClass: 'text-[#486258]',
    incomingPdfBadgeBtnClass: 'bg-white border border-[#DCE8E1] text-[#0F5149]',
    outgoingTimestampClass: 'text-white/85',
    incomingTimestampClass: 'text-[#486258]',
    outgoingTranslateBtnClass: 'text-white/90 hover:text-white',
    incomingTranslateBtnClass: 'text-[#0F5149] hover:text-[#0B3D37]',
    outgoingLinkClass: 'text-[#DCFCE7] hover:text-white decoration-[#DCFCE7]/85',
    incomingLinkClass: 'text-[#027EB5] hover:text-[#0369A1] decoration-[#027EB5]/75',
    outgoingReadMoreClass: 'text-[#DCFCE7]',
    incomingReadMoreClass: 'text-[#027EB5]',
    outgoingDividerBorderClass: 'border-white/25',
    incomingDividerBorderClass: 'border-[#DCE8E1]',
    reactionBadgeInactiveClass: 'bg-white border-[#DCE8E1] text-[#14241E]',
    selectionHighlightClass: 'bg-[#0F5149]/14',
    composerBarClass: 'bg-[#F8FBF9] border-[#DCE8E1]',
    composerInputPillClass:
      'border-[#DCE8E1] bg-white focus-within:border-[#0F5149]',
    composerTextareaClass: 'text-[#14241E] placeholder:text-[#486258]/75',
    composerIconBtnClass: 'hover:bg-[#EDF5F0] text-[#486258] hover:text-[#0F5149]',
    composerSendBtnClass: 'bg-[#0F5149] hover:bg-[#0B3D37] text-white',
    accentBgClass: 'bg-[#0F5149]',
  },
  {
    id: 'tahajjud_dark',
    label: 'Tahajjud Emerald',
    subtitle: 'Islamic dark night-emerald theme with calm contrast',
    modeBadgeLabel: 'Night',
    isDark: true,
    wallpaperClass: 'chat-theme-tahajjud-dark',
    previewHeaderBgClass: 'bg-[#0D1F19] border-b border-[#1E3A30]',
    previewHeaderAccentDotClass: 'bg-[#34D399]',
    previewDatePillClass: 'bg-[#122821]/95 text-[#CBE7DC] border border-[#224035]',
    previewModePillClass: 'bg-[#152A23] text-[#6EE7B7] border border-[#224035]',
    appShellBgClass: 'bg-[#081410]',
    appShellTextClass: 'text-[#ECFDF5]',
    topHeaderBgClass: 'bg-[#0D1F19]/95 backdrop-blur-md',
    topHeaderBorderClass: 'border-[#1E3A30]',
    topHeaderBrandBadgeClass: 'bg-[#115E4B] text-white',
    topHeaderTitleClass: 'text-[#ECFDF5]',
    topHeaderSubtextClass: 'text-[#9EC2B5]',
    topHeaderBtnHoverClass: 'text-[#6EE7B7] hover:bg-[#152A23]',
    dropdownBgClass: 'bg-[#0D1F19]',
    dropdownHeaderBgClass: 'bg-[#122821]',
    dropdownBorderClass: 'border-[#1E3A30]',
    dropdownItemTextClass: 'text-[#ECFDF5]',
    dropdownItemHoverClass: 'hover:bg-[#152A23]',
    sidebarPanelClass: 'bg-[#0D1F19] lg:border-[#1E3A30]',
    sidebarSectionBorderClass: 'border-[#1E3A30]',
    sidebarTabTrackClass: 'bg-[#081410]',
    sidebarActiveTabClass: 'bg-[#152A23] text-[#ECFDF5] shadow-xs',
    sidebarInactiveTabClass: 'text-[#9EC2B5] hover:text-[#ECFDF5]',
    sidebarSearchClass:
      'border-[#1E3A30] bg-[#122821] text-[#ECFDF5] placeholder:text-[#9EC2B5]/70 focus:border-[#34D399] focus:bg-[#152A23]',
    sidebarRowActiveClass: 'bg-[#152A23]',
    sidebarRowHoverClass: 'hover:bg-[#122821]',
    sidebarDividerClass: 'divide-[#1E3A30]/80',
    sidebarMutedTextClass: 'text-[#9EC2B5]',
    sidebarPrimaryTextClass: 'text-[#ECFDF5]',
    bottomNavClass: 'bg-[#0D1F19]/95 backdrop-blur-md border-[#1E3A30]',
    bottomNavActiveClass: 'text-[#34D399]',
    bottomNavInactiveClass: 'text-[#9EC2B5] hover:text-[#6EE7B7]',
    accentSolidBtnClass: 'bg-[#115E4B] hover:bg-[#16775F] text-white',
    accentPillClass: 'border-[#224035] bg-[#152A23] text-[#6EE7B7]',
    modalSurfaceClass: 'bg-[#0D1F19] border-[#1E3A30]',
    modalBodyBgClass: 'bg-[#081410]',
    floatingSurfaceClass: 'bg-[#122821] text-[#ECFDF5]',
    floatingBorderClass: 'border-[#224035]',
    floatingHoverClass: 'hover:bg-[#19352C]',
    replyQuoteCardClass:
      'bg-[#152A23] border-[#224035] border-l-[#34D399] text-[#ECFDF5]',
    containerBorderClass: 'bg-[#081410] lg:border-[#1E3A30]',
    headerBgClass: 'bg-[#0D1F19]',
    headerBorderClass: 'border-[#1E3A30]',
    headerTitleClass: 'text-[#ECFDF5]',
    headerSubtextClass: 'text-[#9EC2B5]',
    headerAccentTextClass: 'text-[#34D399]',
    headerIconHoverClass: 'text-[#6EE7B7] hover:bg-[#152A23]',
    headerShieldBtnClass:
      'border-[#224035] bg-[#122821] hover:bg-[#19352C] text-[#6EE7B7]',
    datePillClass: 'bg-[#122821]/95 border-[#224035] text-[#CBE7DC]',
    bismillahPillClass: 'bg-[#122821]/95 border-[#224035] text-[#CBE7DC]',
    emptyTitleClass: 'text-[#ECFDF5]',
    emptyBodyClass: 'text-[#9EC2B5]',
    outgoingBubbleClass: 'bg-[#115E4B] text-white rounded-br-sm',
    incomingBubbleClass:
      'bg-[#152A23] border border-[#224035] text-[#ECFDF5] rounded-bl-sm',
    outgoingQuoteClass: 'bg-black/25 border-[#6EE7B7]/80 text-white',
    outgoingQuoteAuthorClass: 'text-[#A7F3D0]',
    incomingQuoteClass: 'bg-[#0D1F19] border-[#34D399] text-[#ECFDF5]',
    incomingQuoteAuthorClass: 'text-[#6EE7B7]',
    outgoingPdfCardClass:
      'bg-black/25 hover:bg-black/35 border border-white/15 text-white',
    outgoingPdfBadgeBtnClass: 'bg-white/15 text-white',
    incomingPdfCardClass:
      'bg-[#0D1F19] hover:bg-[#19352C] border border-[#224035] text-[#ECFDF5]',
    incomingPdfSubtextClass: 'text-[#9EC2B5]',
    incomingPdfBadgeBtnClass:
      'bg-[#152A23] border border-[#224035] text-[#6EE7B7]',
    outgoingTimestampClass: 'text-white/85',
    incomingTimestampClass: 'text-[#9EC2B5]',
    outgoingTranslateBtnClass: 'text-[#A7F3D0] hover:text-white',
    incomingTranslateBtnClass: 'text-[#6EE7B7] hover:text-[#A7F3D0]',
    outgoingLinkClass: 'text-[#A7F3D0] hover:text-white decoration-[#A7F3D0]/85',
    incomingLinkClass: 'text-[#6EE7B7] hover:text-[#A7F3D0] decoration-[#6EE7B7]/80',
    outgoingReadMoreClass: 'text-[#A7F3D0]',
    incomingReadMoreClass: 'text-[#6EE7B7]',
    outgoingDividerBorderClass: 'border-white/20',
    incomingDividerBorderClass: 'border-[#224035]',
    reactionBadgeInactiveClass:
      'bg-[#152A23] border-[#224035] text-[#ECFDF5]',
    selectionHighlightClass: 'bg-[#34D399]/18',
    composerBarClass: 'bg-[#0D1F19] border-[#1E3A30]',
    composerInputPillClass:
      'border-[#224035] bg-[#152A23] focus-within:border-[#34D399]',
    composerTextareaClass: 'text-[#ECFDF5] placeholder:text-[#9EC2B5]/75',
    composerIconBtnClass: 'hover:bg-[#19352C] text-[#9EC2B5] hover:text-[#6EE7B7]',
    composerSendBtnClass: 'bg-[#115E4B] hover:bg-[#16775F] text-white',
    accentBgClass: 'bg-[#115E4B]',
  },
  {
    id: 'madinah_paper',
    label: 'Madinah Parchment',
    subtitle: 'Warm book-paper UI with classic bronze-umber bubbles',
    modeBadgeLabel: 'Paper',
    isDark: false,
    wallpaperClass: 'chat-theme-madinah-paper',
    previewHeaderBgClass: 'bg-[#FFFDF9] border-b border-[#E6DEC8]',
    previewHeaderAccentDotClass: 'bg-[#6B5327]',
    previewDatePillClass: 'bg-[#FFFDF9]/95 text-[#564830] border border-[#E6DEC8]',
    previewModePillClass: 'bg-[#F3ECDC] text-[#6B5327] border border-[#E6DEC8]',
    appShellBgClass: 'bg-[#FAF6EE]',
    appShellTextClass: 'text-[#231C10]',
    topHeaderBgClass: 'bg-[#FFFDF9]/95 backdrop-blur-md',
    topHeaderBorderClass: 'border-[#E6DEC8]',
    topHeaderBrandBadgeClass: 'bg-[#6B5327] text-white',
    topHeaderTitleClass: 'text-[#231C10]',
    topHeaderSubtextClass: 'text-[#63563F]',
    topHeaderBtnHoverClass: 'text-[#6B5327] hover:bg-[#F3ECDC]',
    dropdownBgClass: 'bg-[#FFFDF9]',
    dropdownHeaderBgClass: 'bg-[#FAF6EE]',
    dropdownBorderClass: 'border-[#E6DEC8]',
    dropdownItemTextClass: 'text-[#231C10]',
    dropdownItemHoverClass: 'hover:bg-[#F3ECDC]',
    sidebarPanelClass: 'bg-[#FFFDF9] lg:border-[#E6DEC8]',
    sidebarSectionBorderClass: 'border-[#E6DEC8]',
    sidebarTabTrackClass: 'bg-[#F3ECDC]',
    sidebarActiveTabClass: 'bg-[#FFFDF9] text-[#231C10] shadow-xs',
    sidebarInactiveTabClass: 'text-[#63563F] hover:text-[#231C10]',
    sidebarSearchClass:
      'border-[#E6DEC8] bg-[#FAF6EE] text-[#231C10] placeholder:text-[#63563F]/75 focus:border-[#6B5327] focus:bg-[#FFFDF9]',
    sidebarRowActiveClass: 'bg-[#F3ECDC]',
    sidebarRowHoverClass: 'hover:bg-[#FAF6EE]',
    sidebarDividerClass: 'divide-[#E6DEC8]/80',
    sidebarMutedTextClass: 'text-[#63563F]',
    sidebarPrimaryTextClass: 'text-[#231C10]',
    bottomNavClass: 'bg-[#FFFDF9]/95 backdrop-blur-md border-[#E6DEC8]',
    bottomNavActiveClass: 'text-[#6B5327]',
    bottomNavInactiveClass: 'text-[#63563F] hover:text-[#6B5327]',
    accentSolidBtnClass: 'bg-[#6B5327] hover:bg-[#54401D] text-white',
    accentPillClass: 'border-[#6B5327]/30 bg-[#F3ECDC] text-[#6B5327]',
    modalSurfaceClass: 'bg-[#FFFDF9] border-[#E6DEC8]',
    modalBodyBgClass: 'bg-[#FAF6EE]',
    floatingSurfaceClass: 'bg-[#FFFDF9] text-[#231C10]',
    floatingBorderClass: 'border-[#E6DEC8]',
    floatingHoverClass: 'hover:bg-[#F3ECDC]',
    replyQuoteCardClass:
      'bg-[#FFFDF9] border-[#E6DEC8] border-l-[#6B5327] text-[#231C10]',
    containerBorderClass: 'bg-[#FFFDF9] lg:border-[#E6DEC8]',
    headerBgClass: 'bg-[#FFFDF9]',
    headerBorderClass: 'border-[#E6DEC8]',
    headerTitleClass: 'text-[#231C10]',
    headerSubtextClass: 'text-[#63563F]',
    headerAccentTextClass: 'text-[#6B5327]',
    headerIconHoverClass: 'text-[#6B5327] hover:bg-[#F3ECDC]',
    headerShieldBtnClass:
      'border-[#E6DEC8] bg-[#FAF6EE] hover:bg-[#EFE7D5] text-[#6B5327]',
    datePillClass: 'bg-[#FFFDF9]/95 border-[#E6DEC8] text-[#564830]',
    bismillahPillClass: 'bg-[#FFFDF9]/95 border-[#E6DEC8] text-[#564830]',
    emptyTitleClass: 'text-[#231C10]',
    emptyBodyClass: 'text-[#63563F]',
    outgoingBubbleClass: 'bg-[#6B5327] text-white rounded-br-sm',
    incomingBubbleClass:
      'bg-[#FFFDF9] border border-[#E6DEC8] text-[#231C10] rounded-bl-sm',
    outgoingQuoteClass: 'bg-black/15 border-white/80 text-white/95',
    outgoingQuoteAuthorClass: 'text-[#FEF3C7]',
    incomingQuoteClass: 'bg-[#FAF6EE] border-[#6B5327] text-[#231C10]',
    incomingQuoteAuthorClass: 'text-[#6B5327]',
    outgoingPdfCardClass:
      'bg-black/15 hover:bg-black/20 border border-white/15 text-white',
    outgoingPdfBadgeBtnClass: 'bg-white/15 text-white',
    incomingPdfCardClass:
      'bg-[#FAF6EE] hover:bg-[#F3ECDC] border border-[#E6DEC8] text-[#231C10]',
    incomingPdfSubtextClass: 'text-[#63563F]',
    incomingPdfBadgeBtnClass:
      'bg-[#FFFDF9] border border-[#E6DEC8] text-[#6B5327]',
    outgoingTimestampClass: 'text-white/85',
    incomingTimestampClass: 'text-[#63563F]',
    outgoingTranslateBtnClass: 'text-white/90 hover:text-white',
    incomingTranslateBtnClass: 'text-[#6B5327] hover:text-[#54401D]',
    outgoingLinkClass: 'text-[#FEF3C7] hover:text-white decoration-[#FEF3C7]/85',
    incomingLinkClass: 'text-[#027EB5] hover:text-[#0369A1] decoration-[#027EB5]/75',
    outgoingReadMoreClass: 'text-[#FEF3C7]',
    incomingReadMoreClass: 'text-[#027EB5]',
    outgoingDividerBorderClass: 'border-white/25',
    incomingDividerBorderClass: 'border-[#E6DEC8]',
    reactionBadgeInactiveClass: 'bg-[#FFFDF9] border-[#E6DEC8] text-[#231C10]',
    selectionHighlightClass: 'bg-[#6B5327]/14',
    composerBarClass: 'bg-[#F8F3E8] border-[#E6DEC8]',
    composerInputPillClass:
      'border-[#E6DEC8] bg-[#FFFDF9] focus-within:border-[#6B5327]',
    composerTextareaClass: 'text-[#231C10] placeholder:text-[#63563F]/75',
    composerIconBtnClass: 'hover:bg-[#F3ECDC] text-[#63563F] hover:text-[#6B5327]',
    composerSendBtnClass: 'bg-[#6B5327] hover:bg-[#54401D] text-white',
    accentBgClass: 'bg-[#6B5327]',
  },
  {
    id: 'fajr_teal',
    label: 'Fajr Noor Teal',
    subtitle: 'Modern coastal sky & deep serene teal',
    modeBadgeLabel: 'Light',
    isDark: false,
    wallpaperClass: 'chat-theme-fajr-teal',
    previewHeaderBgClass: 'bg-white border-b border-[#CFE4E6]',
    previewHeaderAccentDotClass: 'bg-[#0E6268]',
    previewDatePillClass: 'bg-white/95 text-[#2C5357] border border-[#CFE4E6]',
    previewModePillClass: 'bg-[#E7F4F5] text-[#0E6268] border border-[#CFE4E6]',
    appShellBgClass: 'bg-[#F0F9F9]',
    appShellTextClass: 'text-[#102A2E]',
    topHeaderBgClass: 'bg-white/95 backdrop-blur-md',
    topHeaderBorderClass: 'border-[#CFE4E6]',
    topHeaderBrandBadgeClass: 'bg-[#0E6268] text-white',
    topHeaderTitleClass: 'text-[#102A2E]',
    topHeaderSubtextClass: 'text-[#3F6368]',
    topHeaderBtnHoverClass: 'text-[#0E6268] hover:bg-[#E7F4F5]',
    dropdownBgClass: 'bg-white',
    dropdownHeaderBgClass: 'bg-[#F0F9F9]',
    dropdownBorderClass: 'border-[#CFE4E6]',
    dropdownItemTextClass: 'text-[#102A2E]',
    dropdownItemHoverClass: 'hover:bg-[#E7F4F5]',
    sidebarPanelClass: 'bg-white lg:border-[#CFE4E6]',
    sidebarSectionBorderClass: 'border-[#CFE4E6]',
    sidebarTabTrackClass: 'bg-[#E7F4F5]',
    sidebarActiveTabClass: 'bg-white text-[#102A2E] shadow-xs',
    sidebarInactiveTabClass: 'text-[#3F6368] hover:text-[#102A2E]',
    sidebarSearchClass:
      'border-[#CFE4E6] bg-[#F0F9F9] text-[#102A2E] placeholder:text-[#3F6368]/75 focus:border-[#0E6268] focus:bg-white',
    sidebarRowActiveClass: 'bg-[#E7F4F5]',
    sidebarRowHoverClass: 'hover:bg-[#F5FBFB]',
    sidebarDividerClass: 'divide-[#CFE4E6]/80',
    sidebarMutedTextClass: 'text-[#3F6368]',
    sidebarPrimaryTextClass: 'text-[#102A2E]',
    bottomNavClass: 'bg-white/95 backdrop-blur-md border-[#CFE4E6]',
    bottomNavActiveClass: 'text-[#0E6268]',
    bottomNavInactiveClass: 'text-[#3F6368] hover:text-[#0E6268]',
    accentSolidBtnClass: 'bg-[#0E6268] hover:bg-[#0A4B50] text-white',
    accentPillClass: 'border-[#0E6268]/30 bg-[#E7F4F5] text-[#0E6268]',
    modalSurfaceClass: 'bg-white border-[#CFE4E6]',
    modalBodyBgClass: 'bg-[#F0F9F9]',
    floatingSurfaceClass: 'bg-white text-[#102A2E]',
    floatingBorderClass: 'border-[#CFE4E6]',
    floatingHoverClass: 'hover:bg-[#E7F4F5]',
    replyQuoteCardClass:
      'bg-white border-[#CFE4E6] border-l-[#0E6268] text-[#102A2E]',
    containerBorderClass: 'bg-white lg:border-[#CFE4E6]',
    headerBgClass: 'bg-white',
    headerBorderClass: 'border-[#CFE4E6]',
    headerTitleClass: 'text-[#102A2E]',
    headerSubtextClass: 'text-[#3F6368]',
    headerAccentTextClass: 'text-[#0E6268]',
    headerIconHoverClass: 'text-[#0E6268] hover:bg-[#E7F4F5]',
    headerShieldBtnClass:
      'border-[#CFE4E6] bg-[#F0F9F9] hover:bg-[#E1F1F2] text-[#0E6268]',
    datePillClass: 'bg-white/95 border-[#CFE4E6] text-[#2C5357]',
    bismillahPillClass: 'bg-white/95 border-[#CFE4E6] text-[#2C5357]',
    emptyTitleClass: 'text-[#102A2E]',
    emptyBodyClass: 'text-[#3F6368]',
    outgoingBubbleClass: 'bg-[#0E6268] text-white rounded-br-sm',
    incomingBubbleClass:
      'bg-white border border-[#CFE4E6] text-[#102A2E] rounded-bl-sm',
    outgoingQuoteClass: 'bg-black/15 border-white/80 text-white/95',
    outgoingQuoteAuthorClass: 'text-[#CFFAFE]',
    incomingQuoteClass: 'bg-[#F0F9F9] border-[#0E6268] text-[#102A2E]',
    incomingQuoteAuthorClass: 'text-[#0E6268]',
    outgoingPdfCardClass:
      'bg-black/15 hover:bg-black/20 border border-white/15 text-white',
    outgoingPdfBadgeBtnClass: 'bg-white/15 text-white',
    incomingPdfCardClass:
      'bg-[#F0F9F9] hover:bg-[#E4F2F3] border border-[#CFE4E6] text-[#102A2E]',
    incomingPdfSubtextClass: 'text-[#3F6368]',
    incomingPdfBadgeBtnClass: 'bg-white border border-[#CFE4E6] text-[#0E6268]',
    outgoingTimestampClass: 'text-white/85',
    incomingTimestampClass: 'text-[#3F6368]',
    outgoingTranslateBtnClass: 'text-white/90 hover:text-white',
    incomingTranslateBtnClass: 'text-[#0E6268] hover:text-[#0A4B50]',
    outgoingLinkClass: 'text-[#CFFAFE] hover:text-white decoration-[#CFFAFE]/85',
    incomingLinkClass: 'text-[#027EB5] hover:text-[#0369A1] decoration-[#027EB5]/75',
    outgoingReadMoreClass: 'text-[#CFFAFE]',
    incomingReadMoreClass: 'text-[#027EB5]',
    outgoingDividerBorderClass: 'border-white/25',
    incomingDividerBorderClass: 'border-[#CFE4E6]',
    reactionBadgeInactiveClass: 'bg-white border-[#CFE4E6] text-[#102A2E]',
    selectionHighlightClass: 'bg-[#0E6268]/14',
    composerBarClass: 'bg-[#F6FBFB] border-[#CFE4E6]',
    composerInputPillClass:
      'border-[#CFE4E6] bg-white focus-within:border-[#0E6268]',
    composerTextareaClass: 'text-[#102A2E] placeholder:text-[#3F6368]/75',
    composerIconBtnClass: 'hover:bg-[#E7F4F5] text-[#3F6368] hover:text-[#0E6268]',
    composerSendBtnClass: 'bg-[#0E6268] hover:bg-[#0A4B50] text-white',
    accentBgClass: 'bg-[#0E6268]',
  },
  {
    id: 'haramain_midnight',
    label: 'Haramain Midnight & Gold',
    subtitle: 'Luxury deep midnight dark UI with warm gold accents',
    modeBadgeLabel: 'Luxury Dark',
    isDark: true,
    wallpaperClass: 'chat-theme-haramain-midnight',
    previewHeaderBgClass: 'bg-[#111827] border-b border-[#24324B]',
    previewHeaderAccentDotClass: 'bg-[#F59E0B]',
    previewDatePillClass: 'bg-[#162033]/95 text-[#CBD5E1] border border-[#2A3955]',
    previewModePillClass: 'bg-[#192338] text-[#FCD34D] border border-[#2A3955]',
    appShellBgClass: 'bg-[#0B1120]',
    appShellTextClass: 'text-[#F8FAFC]',
    topHeaderBgClass: 'bg-[#111827]/95 backdrop-blur-md',
    topHeaderBorderClass: 'border-[#24324B]',
    topHeaderBrandBadgeClass: 'bg-[#926418] text-white',
    topHeaderTitleClass: 'text-[#F8FAFC]',
    topHeaderSubtextClass: 'text-[#94A3B8]',
    topHeaderBtnHoverClass: 'text-[#FCD34D] hover:bg-[#192338]',
    dropdownBgClass: 'bg-[#111827]',
    dropdownHeaderBgClass: 'bg-[#162033]',
    dropdownBorderClass: 'border-[#24324B]',
    dropdownItemTextClass: 'text-[#F8FAFC]',
    dropdownItemHoverClass: 'hover:bg-[#192338]',
    sidebarPanelClass: 'bg-[#111827] lg:border-[#24324B]',
    sidebarSectionBorderClass: 'border-[#24324B]',
    sidebarTabTrackClass: 'bg-[#0B1120]',
    sidebarActiveTabClass: 'bg-[#192338] text-[#F8FAFC] shadow-xs',
    sidebarInactiveTabClass: 'text-[#94A3B8] hover:text-[#F8FAFC]',
    sidebarSearchClass:
      'border-[#24324B] bg-[#162033] text-[#F8FAFC] placeholder:text-[#94A3B8]/70 focus:border-[#F59E0B] focus:bg-[#192338]',
    sidebarRowActiveClass: 'bg-[#192338]',
    sidebarRowHoverClass: 'hover:bg-[#162033]',
    sidebarDividerClass: 'divide-[#24324B]/80',
    sidebarMutedTextClass: 'text-[#94A3B8]',
    sidebarPrimaryTextClass: 'text-[#F8FAFC]',
    bottomNavClass: 'bg-[#111827]/95 backdrop-blur-md border-[#24324B]',
    bottomNavActiveClass: 'text-[#FCD34D]',
    bottomNavInactiveClass: 'text-[#94A3B8] hover:text-[#FCD34D]',
    accentSolidBtnClass: 'bg-[#926418] hover:bg-[#AD7820] text-white',
    accentPillClass: 'border-[#2A3955] bg-[#192338] text-[#FCD34D]',
    modalSurfaceClass: 'bg-[#111827] border-[#24324B]',
    modalBodyBgClass: 'bg-[#0B1120]',
    floatingSurfaceClass: 'bg-[#162033] text-[#F8FAFC]',
    floatingBorderClass: 'border-[#2A3955]',
    floatingHoverClass: 'hover:bg-[#1E2B44]',
    replyQuoteCardClass:
      'bg-[#192338] border-[#2A3955] border-l-[#F59E0B] text-[#F8FAFC]',
    containerBorderClass: 'bg-[#0B1120] lg:border-[#24324B]',
    headerBgClass: 'bg-[#111827]',
    headerBorderClass: 'border-[#24324B]',
    headerTitleClass: 'text-[#F8FAFC]',
    headerSubtextClass: 'text-[#94A3B8]',
    headerAccentTextClass: 'text-[#FCD34D]',
    headerIconHoverClass: 'text-[#FCD34D] hover:bg-[#192338]',
    headerShieldBtnClass:
      'border-[#2A3955] bg-[#162033] hover:bg-[#1E2B44] text-[#FCD34D]',
    datePillClass: 'bg-[#162033]/95 border-[#2A3955] text-[#CBD5E1]',
    bismillahPillClass: 'bg-[#162033]/95 border-[#2A3955] text-[#CBD5E1]',
    emptyTitleClass: 'text-[#F8FAFC]',
    emptyBodyClass: 'text-[#94A3B8]',
    outgoingBubbleClass: 'bg-[#926418] text-white rounded-br-sm',
    incomingBubbleClass:
      'bg-[#192338] border border-[#2A3955] text-[#F8FAFC] rounded-bl-sm',
    outgoingQuoteClass: 'bg-black/25 border-[#FCD34D]/80 text-white',
    outgoingQuoteAuthorClass: 'text-[#FEF3C7]',
    incomingQuoteClass: 'bg-[#111827] border-[#F59E0B] text-[#F8FAFC]',
    incomingQuoteAuthorClass: 'text-[#FCD34D]',
    outgoingPdfCardClass:
      'bg-black/25 hover:bg-black/35 border border-white/15 text-white',
    outgoingPdfBadgeBtnClass: 'bg-white/15 text-white',
    incomingPdfCardClass:
      'bg-[#111827] hover:bg-[#1E2B44] border border-[#2A3955] text-[#F8FAFC]',
    incomingPdfSubtextClass: 'text-[#94A3B8]',
    incomingPdfBadgeBtnClass:
      'bg-[#192338] border border-[#2A3955] text-[#FCD34D]',
    outgoingTimestampClass: 'text-white/85',
    incomingTimestampClass: 'text-[#94A3B8]',
    outgoingTranslateBtnClass: 'text-[#FEF3C7] hover:text-white',
    incomingTranslateBtnClass: 'text-[#FCD34D] hover:text-[#FEF3C7]',
    outgoingLinkClass: 'text-[#FEF3C7] hover:text-white decoration-[#FEF3C7]/85',
    incomingLinkClass: 'text-[#FCD34D] hover:text-[#FEF3C7] decoration-[#FCD34D]/80',
    outgoingReadMoreClass: 'text-[#FEF3C7]',
    incomingReadMoreClass: 'text-[#FCD34D]',
    outgoingDividerBorderClass: 'border-white/25',
    incomingDividerBorderClass: 'border-[#2A3955]',
    reactionBadgeInactiveClass:
      'bg-[#192338] border-[#2A3955] text-[#F8FAFC]',
    selectionHighlightClass: 'bg-[#F59E0B]/18',
    composerBarClass: 'bg-[#111827] border-[#24324B]',
    composerInputPillClass:
      'border-[#2A3955] bg-[#192338] focus-within:border-[#F59E0B]',
    composerTextareaClass: 'text-[#F8FAFC] placeholder:text-[#94A3B8]/75',
    composerIconBtnClass: 'hover:bg-[#1E2B44] text-[#94A3B8] hover:text-[#FCD34D]',
    composerSendBtnClass: 'bg-[#926418] hover:bg-[#AD7820] text-white',
    accentBgClass: 'bg-[#926418]',
  },
  {
    id: 'safa_pastel',
    label: 'Safa Rose & Sage',
    subtitle: 'Porcelain-rose soft dual-tone UI with plum-indigo ink',
    modeBadgeLabel: 'Light',
    isDark: false,
    wallpaperClass: 'chat-theme-safa-pastel',
    previewHeaderBgClass: 'bg-white border-b border-[#EADEE3]',
    previewHeaderAccentDotClass: 'bg-[#4E345B]',
    previewDatePillClass: 'bg-white/95 text-[#584552] border border-[#EADEE3]',
    previewModePillClass: 'bg-[#F5EDF1] text-[#4E345B] border border-[#EADEE3]',
    appShellBgClass: 'bg-[#F9F5F7]',
    appShellTextClass: 'text-[#1F1824]',
    topHeaderBgClass: 'bg-white/95 backdrop-blur-md',
    topHeaderBorderClass: 'border-[#EADEE3]',
    topHeaderBrandBadgeClass: 'bg-[#4E345B] text-white',
    topHeaderTitleClass: 'text-[#1F1824]',
    topHeaderSubtextClass: 'text-[#614D5C]',
    topHeaderBtnHoverClass: 'text-[#4E345B] hover:bg-[#F5EDF1]',
    dropdownBgClass: 'bg-white',
    dropdownHeaderBgClass: 'bg-[#F9F5F7]',
    dropdownBorderClass: 'border-[#EADEE3]',
    dropdownItemTextClass: 'text-[#1F1824]',
    dropdownItemHoverClass: 'hover:bg-[#F5EDF1]',
    sidebarPanelClass: 'bg-white lg:border-[#EADEE3]',
    sidebarSectionBorderClass: 'border-[#EADEE3]',
    sidebarTabTrackClass: 'bg-[#F5EDF1]',
    sidebarActiveTabClass: 'bg-white text-[#1F1824] shadow-xs',
    sidebarInactiveTabClass: 'text-[#614D5C] hover:text-[#1F1824]',
    sidebarSearchClass:
      'border-[#EADEE3] bg-[#F9F5F7] text-[#1F1824] placeholder:text-[#614D5C]/75 focus:border-[#4E345B] focus:bg-white',
    sidebarRowActiveClass: 'bg-[#F3EAF0]',
    sidebarRowHoverClass: 'hover:bg-[#FBF8FA]',
    sidebarDividerClass: 'divide-[#EADEE3]/80',
    sidebarMutedTextClass: 'text-[#614D5C]',
    sidebarPrimaryTextClass: 'text-[#1F1824]',
    bottomNavClass: 'bg-white/95 backdrop-blur-md border-[#EADEE3]',
    bottomNavActiveClass: 'text-[#4E345B]',
    bottomNavInactiveClass: 'text-[#614D5C] hover:text-[#4E345B]',
    accentSolidBtnClass: 'bg-[#4E345B] hover:bg-[#3B2645] text-white',
    accentPillClass: 'border-[#4E345B]/30 bg-[#F5EDF1] text-[#4E345B]',
    modalSurfaceClass: 'bg-white border-[#EADEE3]',
    modalBodyBgClass: 'bg-[#F9F5F7]',
    floatingSurfaceClass: 'bg-white text-[#1F1824]',
    floatingBorderClass: 'border-[#EADEE3]',
    floatingHoverClass: 'hover:bg-[#F5EDF1]',
    replyQuoteCardClass:
      'bg-white border-[#EADEE3] border-l-[#4E345B] text-[#1F1824]',
    containerBorderClass: 'bg-white lg:border-[#EADEE3]',
    headerBgClass: 'bg-white',
    headerBorderClass: 'border-[#EADEE3]',
    headerTitleClass: 'text-[#1F1824]',
    headerSubtextClass: 'text-[#614D5C]',
    headerAccentTextClass: 'text-[#4E345B]',
    headerIconHoverClass: 'text-[#4E345B] hover:bg-[#F5EDF1]',
    headerShieldBtnClass:
      'border-[#EADEE3] bg-[#F9F5F7] hover:bg-[#F1E7EC] text-[#4E345B]',
    datePillClass: 'bg-white/95 border-[#EADEE3] text-[#584552]',
    bismillahPillClass: 'bg-white/95 border-[#EADEE3] text-[#584552]',
    emptyTitleClass: 'text-[#1F1824]',
    emptyBodyClass: 'text-[#614D5C]',
    outgoingBubbleClass: 'bg-[#4E345B] text-white rounded-br-sm',
    incomingBubbleClass:
      'bg-white border border-[#EADEE3] text-[#1F1824] rounded-bl-sm',
    outgoingQuoteClass: 'bg-black/15 border-white/80 text-white/95',
    outgoingQuoteAuthorClass: 'text-[#F3E8FF]',
    incomingQuoteClass: 'bg-[#F9F5F7] border-[#4E345B] text-[#1F1824]',
    incomingQuoteAuthorClass: 'text-[#4E345B]',
    outgoingPdfCardClass:
      'bg-black/15 hover:bg-black/20 border border-white/15 text-white',
    outgoingPdfBadgeBtnClass: 'bg-white/15 text-white',
    incomingPdfCardClass:
      'bg-[#F9F5F7] hover:bg-[#F2E9EE] border border-[#EADEE3] text-[#1F1824]',
    incomingPdfSubtextClass: 'text-[#614D5C]',
    incomingPdfBadgeBtnClass: 'bg-white border border-[#EADEE3] text-[#4E345B]',
    outgoingTimestampClass: 'text-white/85',
    incomingTimestampClass: 'text-[#614D5C]',
    outgoingTranslateBtnClass: 'text-white/90 hover:text-white',
    incomingTranslateBtnClass: 'text-[#4E345B] hover:text-[#3B2645]',
    outgoingLinkClass: 'text-[#F3E8FF] hover:text-white decoration-[#F3E8FF]/85',
    incomingLinkClass: 'text-[#027EB5] hover:text-[#0369A1] decoration-[#027EB5]/75',
    outgoingReadMoreClass: 'text-[#F3E8FF]',
    incomingReadMoreClass: 'text-[#027EB5]',
    outgoingDividerBorderClass: 'border-white/25',
    incomingDividerBorderClass: 'border-[#EADEE3]',
    reactionBadgeInactiveClass: 'bg-white border-[#EADEE3] text-[#1F1824]',
    selectionHighlightClass: 'bg-[#4E345B]/14',
    composerBarClass: 'bg-[#FCF9FA] border-[#EADEE3]',
    composerInputPillClass:
      'border-[#EADEE3] bg-white focus-within:border-[#4E345B]',
    composerTextareaClass: 'text-[#1F1824] placeholder:text-[#614D5C]/75',
    composerIconBtnClass: 'hover:bg-[#F5EDF1] text-[#614D5C] hover:text-[#4E345B]',
    composerSendBtnClass: 'bg-[#4E345B] hover:bg-[#3B2645] text-white',
    accentBgClass: 'bg-[#4E345B]',
  },
];

export const CHAT_WALLPAPERS: ChatThemeConfig[] = APP_UI_THEMES;

const STORAGE_KEY_BASE = 'family_deen_chat_wallpaper';

function getStorageKey(userId?: string | null): string {
  return userId ? `${STORAGE_KEY_BASE}_${userId}` : STORAGE_KEY_BASE;
}

export function normalizeThemeId(
  raw: string | null | undefined
): ChatWallpaperId {
  if (!raw) return 'masjid_emerald';
  if (APP_UI_THEMES.some((theme) => theme.id === raw)) {
    return raw as ChatWallpaperId;
  }
  if (raw === 'madinah_olive' || raw === 'courtyard') {
    return 'madinah_paper';
  }
  if (raw === 'tahajjud_midnight') {
    return 'tahajjud_dark';
  }
  if (raw === 'noorani_rose') {
    return 'safa_pastel';
  }
  // Map legacy light themes ('lattice', 'emerald', 'alabaster') to default
  return 'masjid_emerald';
}

export function getSavedWallpaper(userId?: string | null): ChatWallpaperId {
  try {
    if (userId) {
      const perUser = window.localStorage.getItem(getStorageKey(userId));
      if (perUser) {
        return normalizeThemeId(perUser);
      }
    }
    const fallback = window.localStorage.getItem(STORAGE_KEY_BASE);
    if (fallback) {
      return normalizeThemeId(fallback);
    }
  } catch {
    // Ignore storage access errors
  }
  return 'masjid_emerald';
}

export function saveWallpaper(
  id: ChatWallpaperId,
  userId?: string | null
): void {
  try {
    const normalized = normalizeThemeId(id);
    window.localStorage.setItem(getStorageKey(userId), normalized);
    window.localStorage.setItem(STORAGE_KEY_BASE, normalized);
  } catch {
    // Ignore storage access errors
  }
}

export function getChatTheme(id?: ChatWallpaperId | null): ChatThemeConfig {
  const normalized = normalizeThemeId(id);
  return (
    APP_UI_THEMES.find((theme) => theme.id === normalized) || APP_UI_THEMES[0]
  );
}

export function getWallpaperClass(id: ChatWallpaperId): string {
  return getChatTheme(id).wallpaperClass;
}
