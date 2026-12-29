#!/bin/bash
# Maslyon Desktop'ın .deb paketini yapar: betikler/paketle.sh <uygulama paketlerinin klasörü>...
# Sonuç: dist/packages/maslyon-desktop_<sürüm>_amd64.deb
set -euo pipefail
mapfile -t packages < <(realpath "$@")
cd "$(dirname "$0")/.."
umask 022
version=$(node -p 'require("./package.json").version')
rm -rf yayin/ilk dist/linux-unpacked dist/app
node betikler/liste.mjs yayin/ilk "${packages[@]}" --kendisiz
npx tsc
node betikler/derle.mjs
npx electron-builder --linux dir -c.compression=store
tree=dist/app; share=$tree/usr/share
mkdir -p "$tree/opt" "$tree/DEBIAN" "$tree/usr/bin" "$tree/usr/lib/systemd/user" dist/packages
mv dist/linux-unpacked "$tree/opt/maslyon-desktop"
ln -s /opt/maslyon-desktop/maslyon-desktop "$tree/usr/bin/maslyon-desktop"
install -Dm644 paket/linux/maslyon-desktop.desktop -t "$share/applications"
install -Dm644 paket/linux/com.maslyon.desktop.policy -t "$share/polkit-1/actions"
install -Dm644 logo/maslyon-desktop.svg -t "$share/icons/hicolor/scalable/apps"
install -Dm644 LICENSE "$share/doc/maslyon-desktop/copyright"
install -m644 paket/linux/maslyon-desktop.{service,timer} "$tree/usr/lib/systemd/user"
size=$(du -sk --apparent-size "$tree" | cut -f1)
sed "s/@VERSION@/$version/; s/@SIZE@/$size/" paket/linux/control >"$tree/DEBIAN/control"
chmod -R u=rwX,go=rX "$tree"
chmod 4755 "$tree/opt/maslyon-desktop/chrome-sandbox"
dpkg-deb -Zzstd -z9 --root-owner-group --build "$tree" "dist/packages/maslyon-desktop_${version}_amd64.deb"
