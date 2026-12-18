// Runs in CI after `cap add android`: grants device-location access and stamps the release version.
import fs from 'node:fs';

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
let manifest = fs.readFileSync(manifestPath, 'utf8');
const permissions = ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION'].filter(name => !manifest.includes(name))
  .map(name => `    <uses-permission android:name="android.permission.${name}" />`);
permissions.push('    <uses-feature android:name="android.hardware.location.gps" android:required="false" />');
manifest = manifest.replace('</manifest>', `${permissions.join('\n')}\n</manifest>`);
fs.writeFileSync(manifestPath, manifest);

const version = process.env.APP_VERSION ?? '1.0.0';
const code = version.split('.').reduce((total, part) => total * 100 + Number(part), 0);
const gradlePath = 'android/app/build.gradle';
const gradle = fs.readFileSync(gradlePath, 'utf8').replace(/versionCode \d+/, `versionCode ${code}`).replace(/versionName "[^"]*"/, `versionName "${version}"`);
fs.writeFileSync(gradlePath, gradle);
console.log(`Android ready: version ${version} (${code}), location permissions added`);
