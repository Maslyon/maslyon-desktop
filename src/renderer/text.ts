import type { Language, Problem } from "../shared/types";

const tr = {
  apps: "Uygulamalar", claude: "Claude", updates: "Güncellemeler", settings: "Ayarlar",
  close: "Kapat", minimize: "Küçült", maximize: "Büyüt", back: "Geri", more: "Diğer",
  previous: "Önceki", next: "Sonraki", features: "Özellikler",
  install: "Kur", open: "Aç", update: "Güncelle", updateAll: "Tümünü Güncelle", stop: "Durdur",
  installing: "Kuruluyor", removing: "Kaldırılıyor", waiting: "Sırada", offline: "Çevrimdışı",
  updateRow: "Güncelleme", check: "Denetle", current: "Her şey güncel", whatsNew: "Yenilikler",
  source: "Kaynak kodu", license: "Lisans", remove: "Kaldır", removeMenu: "Kaldır…",
  removeAsk: (name: string) => `${name} kaldırılsın mı?`, removeAll: "Ayarları ve modelleri de sil",
  cancel: "Vazgeç", again: "Yeniden Dene", notInstalled: "Kurulamadı", notRemoved: "Kaldırılamadı",
  connection: "Claude bağlantısı", connectedTo: "Bağlandığı yer", desktop: "Claude Masaüstü", code: "Claude Code",
  restartFirst: "Claude yeniden açılınca hazır", restart: "Yeniden Aç", noClaude: "Claude kurulu değil", getClaude: "Claude'u İndir",
  connecting: "Bağlanıyor", nothing: "Bağlanacak uygulama yok",
  checkUpdates: "Güncellemeleri denetle", daily: "Günde bir", notify: "Bildirim göster", appearance: "Görünüm",
  auto: "Otomatik", light: "Açık", dark: "Koyu", language: "Dil", noApps: "Uygulama listesi alınamadı",
  problems: {
    network: "İnternet bağlantısı kesildi.", damaged: "İndirilen dosya bozuk.", disk: "Diskte yeterli yer yok.",
    refused: "İzin verilmedi.", busy: "Başka bir kurulum sürüyor.", failed: "Sistem kurulumu tamamlayamadı.",
    "claude-file": "Claude'un ayar dosyası okunamadı", "claude-server": "Uygulama yanıt vermedi",
  } satisfies Record<Problem, string>,
};
const en: typeof tr = {
  apps: "Apps", claude: "Claude", updates: "Updates", settings: "Settings",
  close: "Close", minimize: "Minimize", maximize: "Zoom", back: "Back", more: "More",
  previous: "Previous", next: "Next", features: "Features",
  install: "Install", open: "Open", update: "Update", updateAll: "Update All", stop: "Stop",
  installing: "Installing", removing: "Removing", waiting: "Waiting", offline: "Offline",
  updateRow: "Update", check: "Check", current: "Everything is up to date", whatsNew: "What's new",
  source: "Source code", license: "License", remove: "Remove", removeMenu: "Remove…",
  removeAsk: (name) => `Remove ${name}?`, removeAll: "Also delete settings and models",
  cancel: "Cancel", again: "Try Again", notInstalled: "Could not install", notRemoved: "Could not remove",
  connection: "Claude connection", connectedTo: "Connected to", desktop: "Claude Desktop", code: "Claude Code",
  restartFirst: "Ready when Claude reopens", restart: "Reopen", noClaude: "Claude is not installed", getClaude: "Get Claude",
  connecting: "Connecting", nothing: "No apps to connect",
  checkUpdates: "Check for updates", daily: "Once a day", notify: "Show notifications", appearance: "Appearance",
  auto: "Auto", light: "Light", dark: "Dark", language: "Language", noApps: "Could not get the app list",
  problems: {
    network: "The connection was lost.", damaged: "The download is damaged.", disk: "Not enough disk space.",
    refused: "Permission was not given.", busy: "Another installation is running.", failed: "The system could not finish the installation.",
    "claude-file": "Claude's settings file could not be read", "claude-server": "The app did not answer",
  },
};
export const texts = { tr, en };
export type Text = typeof tr;

export const size = (bytes: number, language: Language) => {
  const [value, unit, digits] = bytes >= 1e9 ? [bytes / 1e9, "GB", 1] : [bytes / 1e6, "MB", bytes < 1e7 ? 1 : 0];
  return `${value.toLocaleString(language, { minimumFractionDigits: 0, maximumFractionDigits: digits })} ${unit}`;
};
