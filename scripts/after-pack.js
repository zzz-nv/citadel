/**
 * electron-builder's built-in binary editing (signAndEditExecutable) unpacks
 * winCodeSign, which contains symlinks 7-Zip cannot create without elevation on
 * this machine. This hook applies the same icon and version strings with the
 * rcedit npm package instead, after the app is packed and before NSIS runs.
 */
const path = require("path");
const fs = require("fs");
const { rcedit } = require("rcedit");

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "win32") return;

  const exeName = `${context.packager.appInfo.productFilename}.exe`;
  const exePath = path.join(context.appOutDir, exeName);
  const iconPath = path.join(__dirname, "..", "resources", "icon.ico");

  if (!fs.existsSync(exePath)) {
    throw new Error(`after-pack: executable not found at ${exePath}`);
  }

  const version = context.packager.appInfo.version;

  await rcedit(exePath, {
    icon: iconPath,
    "file-version": version,
    "product-version": version,
    "version-string": {
      CompanyName: "zzz-nv",
      FileDescription: "citadel",
      ProductName: "citadel",
      LegalCopyright: "Copyright (c) 2026 zzz-nv",
      OriginalFilename: exeName,
    },
  });

  console.log(`[after-pack] icon and version set on ${exeName}`);
};
