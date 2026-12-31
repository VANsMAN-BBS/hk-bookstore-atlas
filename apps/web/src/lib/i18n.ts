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
  'nav.submit': '提交書店資料',
  'nav.menuOpen': '開啟選單',
  'nav.menuClose': '關閉選單',
  'a11y.skipToContent': '跳至主要內容',
  'footer.statement':
    '由 GitHub 驅動提交、人工審核與版本管理的香港實體書店資料庫。公眾透過 GitHub Issue Forms 提交新書店與更正，經自動預檢及維護者審核後，以 Pull Request 合併入正式 JSON 資料；網站只從 Supabase 讀取已公開的資料。',
  'footer.directory': '書店名錄',
  'footer.submitNew': '提交新書店（GitHub）',
  'footer.submitUpdate': '更正書店資料（GitHub）',
  'footer.repository': 'GitHub 倉庫',
  'footer.policy': '資料與審核政策',
  'footer.rights': 'Open source · MIT License',
  'common.loading': '載入中…',
  'common.retry': '再試一次',
  'common.home': '返回首頁',
  'common.viewDirectory': '瀏覽書店名錄',
  'common.submitOnGithub': '透過 GitHub 提交書店資料',
  'common.contributeGuide': '投稿與審核說明',
  'common.notConfigured': '尚未連接資料服務',
} as const;

export type MessageKey = keyof typeof zhHK;

const en: Record<MessageKey, string> = {
  'brand.name': 'HK Bookstore Atlas',
  'brand.latin': 'HK BOOKSTORE ATLAS',
  'nav.home': 'Home',
  'nav.directory': 'Directory',
  'nav.submit': 'Submit data',
  'nav.menuOpen': 'Open menu',
  'nav.menuClose': 'Close menu',
  'a11y.skipToContent': 'Skip to main content',
  'footer.statement':
    'A Hong Kong physical bookstore directory driven by GitHub submissions, human review and versioned data. The public submits new bookstores and corrections through GitHub Issue Forms; after automated preflight and maintainer review, approved changes are merged into the official JSON data via Pull Request. The website only reads published data from Supabase.',
  'footer.directory': 'Directory',
  'footer.submitNew': 'Submit a new bookstore (GitHub)',
  'footer.submitUpdate': 'Update bookstore data (GitHub)',
  'footer.repository': 'GitHub repository',
  'footer.policy': 'Data & review policy',
  'footer.rights': 'Open source · MIT License',
  'common.loading': 'Loading…',
  'common.retry': 'Try again',
  'common.home': 'Back to home',
  'common.viewDirectory': 'Browse the directory',
  'common.submitOnGithub': 'Submit a bookstore via GitHub',
  'common.contributeGuide': 'How submissions are reviewed',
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
