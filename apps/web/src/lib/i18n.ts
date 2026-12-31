import { createContext, useContext } from 'react';

/**
 * Shell-level i18n foundation. Traditional Chinese (zh-HK) is the default and
 * currently the only locale rendered by pages. The English dictionary is kept
 * key-complete so page copy can be migrated without changing the API.
 */
export const SUPPORTED_LOCALES = ['zh-HK', 'en'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'zh-HK';

const zhHK = {
  'brand.name': '香港書店圖譜',
  'brand.latin': 'HK BOOKSTORE ATLAS',
  'nav.home': '首頁',
  'nav.directory': '書店名錄',
  'nav.contribute': '社區投稿',
  'nav.login': '登入',
  'nav.register': '註冊',
  'nav.logout': '登出',
  'nav.menuOpen': '開啟選單',
  'nav.menuClose': '關閉選單',
  'nav.account': '帳戶',
  'a11y.skipToContent': '跳至主要內容',
  'footer.statement':
    '社區協作整理的香港實體書店名錄。所有投稿經審核後才會進入正式資料，關閉的書店亦會保留於歷史記錄。',
  'footer.directory': '書店名錄',
  'footer.contribute': '社區投稿',
  'footer.policy': '資料與審核政策',
  'footer.rights': 'Open source · MIT License',
  'common.loading': '載入中…',
  'common.retry': '再試一次',
  'common.home': '返回首頁',
  'common.viewDirectory': '瀏覽書店名錄',
  'common.submitContribution': '參與社區投稿',
  'common.notConfigured': '尚未連接資料服務',
} as const;

export type MessageKey = keyof typeof zhHK;

const en: Record<MessageKey, string> = {
  'brand.name': 'HK Bookstore Atlas',
  'brand.latin': 'HK BOOKSTORE ATLAS',
  'nav.home': 'Home',
  'nav.directory': 'Directory',
  'nav.contribute': 'Contribute',
  'nav.login': 'Sign in',
  'nav.register': 'Register',
  'nav.logout': 'Sign out',
  'nav.menuOpen': 'Open menu',
  'nav.menuClose': 'Close menu',
  'nav.account': 'Account',
  'a11y.skipToContent': 'Skip to main content',
  'footer.statement':
    'A community-curated directory of physical bookstores in Hong Kong. Every contribution is reviewed before entering official data; closed shops remain in history.',
  'footer.directory': 'Directory',
  'footer.contribute': 'Contribute',
  'footer.policy': 'Data & review policy',
  'footer.rights': 'Open source · MIT License',
  'common.loading': 'Loading…',
  'common.retry': 'Try again',
  'common.home': 'Back to home',
  'common.viewDirectory': 'Browse the directory',
  'common.submitContribution': 'Contribute to the atlas',
  'common.notConfigured': 'Data service not connected',
};

export const dictionaries: Record<Locale, Record<MessageKey, string>> = {
  'zh-HK': zhHK,
  en,
};

export interface I18nValue {
  locale: Locale;
  t: (key: MessageKey) => string;
}

export const I18nContext = createContext<I18nValue>({
  locale: DEFAULT_LOCALE,
  t: (key) => dictionaries[DEFAULT_LOCALE][key],
});

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}
