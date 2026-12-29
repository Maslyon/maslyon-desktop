# Maslyon Desktop

<img src="logo/maslyon-desktop.svg" width="96" alt="">

Installs, opens and updates Maslyon apps, and connects them to Claude with one switch.
Free and open source. No account, no tracking.

**[Download](https://github.com/Maslyon/maslyon-desktop/releases/latest)** the `.deb` file for Ubuntu or Debian (x64), then open it, or:

```bash
sudo apt install ./maslyon-desktop_*_amd64.deb
```

- New versions of all apps, and of Maslyon Desktop itself, show up as a notification. Nothing is installed until you say so.
- The app list is signed. Downloads are checked against it before they are installed.
- The Claude connection is a local MCP server that belongs to each app. Only that app's entry in Claude's settings changes, after a backup.

Apps: [Maslyon Upscale](https://github.com/Maslyon/maslyon-upscale), enlarges and repairs photos. [Maslyon Dikte](https://github.com/Maslyon/maslyon-dikte), types what you say.

---

**Türkçe:** Maslyon uygulamalarını kurar, açar, günceller ve tek düğmeyle Claude'a bağlar. Ücretsiz ve açık kaynaklı.
[İndir](https://github.com/Maslyon/maslyon-desktop/releases/latest), inen `.deb` dosyasını aç ve kur. Yeni sürüm çıkınca
bildirim gelir, sen onaylamadan hiçbir şey kurulmaz.

## Geliştirme

| Klasör | İçinde ne var |
|---|---|
| `src/` | Program: `main/` (liste, indirme, Claude), `platform/` (sisteme bağlı her şey), `renderer/` (ekranlar) |
| `paket/linux/` | .deb parçaları; `helper` yönetici yetkisiyle çalışan tek dosya |
| `magaza/` | Listeye giren uygulamalar: ad, yenilikler, logo, ekran görüntüsü |
| `betikler/` | Derleme, paketleme, imzalı liste ve yayın |

Upscale'in kaynağı `uygulamalar/maslyon-upscale` içine ayrıca indirilir. İlk seferde `npm ci` ve `npx install-electron`, sonra:

```bash
betikler/paketle.sh uygulamalar/*/dist/packages
```

Denemeler görünmez ekranda çalışır, sisteme ve gerçek Claude ayarına dokunmaz:

```bash
npm test
```

**Yeni sürüm çıkarmak:** `package.json` içindeki sürüm artırılır, `magaza/<uygulama>/app.json` içine yenilikler yazılır,
paket yapılır, sonra:

```bash
node betikler/yayinla.mjs --yukle
```

Lisans: [AGPL-3.0](LICENSE)
