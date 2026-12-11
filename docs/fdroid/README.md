# Submitting CyberJuke to F-Droid

[`io.github.iamandelib.cyberjuke.yml`](io.github.iamandelib.cyberjuke.yml) is the recipe for [fdroiddata](https://gitlab.com/fdroid/fdroiddata), in the field order `fdroid rewritemeta` writes and without comments, so it can be pasted as is. It is modelled on Voyager's Capacitor recipe: on the buildserver's default JDK (21), F-Droid installs Debian's `nodejs` and `npm` (from forky, at the F-Droid reviewers' request), builds the web app, runs `cap sync`, then builds `android/app` with Gradle. GitHub's workflows build with Node 24.24.0; the reproducible check below proves Debian's Node gives the same APK. `Binaries` and `AllowedAPKSigningKeys` let F-Droid ship the GitHub-signed APK when its own build matches it.

The store listing (title, descriptions, icon, feature graphic, screenshots, per-version changelogs) comes from [`fastlane/metadata/android/en-US/`](../../fastlane/metadata/android/en-US) in this repository. F-Droid reads it from the tagged commit, so nothing about the listing goes in the recipe.

## Status

Submitted: [fdroiddata merge request !51856](https://gitlab.com/fdroid/fdroiddata/-/merge_requests/51856), waiting for review. Reproducible build checks passed for v1.0.1, v1.0.2, v1.1.0, v1.1.1, v1.1.2, v1.2.0, v1.3.0, v1.3.4, v1.5.0, v1.5.1, v1.5.2, v1.5.3, v1.6.0, v1.7.0, v1.7.1, v1.8.0 and v1.8.1 (Actions → Reproducible build check); 1.0.0's signing re-aligned two files, so F-Droid's build can't match it (see the CHANGELOG). The recipe holds only the newest release, as fdroiddata asks until an app is included; it is exactly as `fdroid rewritemeta` writes it and passes `fdroid lint`.

The merge request says: it is a Capacitor app, and `scandelete: node_modules` removes the prebuilt binaries the scanner flags there after the web build; builds are reproducible with the developer's signature (`Binaries` + `AllowedAPKSigningKeys`); it is `NonFreeNet` (YouTube through NewPipeExtractor, Jukebox MP3s from latex.gg, Cyberspace's Firestore); NewPipeExtractor comes from JitPack, as in NewPipe's own recipe.

## Each release

1. **Publish it** with the Release workflow (Actions → Release). It tags the commit `v<version>`.
2. **Check the build is reproducible:** run **Actions → Reproducible build check** on the tag twice, as it is and with `debian_node: forky` (the Node.js the recipe installs). It rebuilds the tag unsigned, as F-Droid does, and compares it with the signed APK. To do the same by hand:
   ```bash
   git clone https://github.com/IamAndelib/CyberJuke && cd CyberJuke && git checkout v<version>
   npm ci --ignore-scripts && npm run build && npx cap sync android --deployment
   cd android && ./gradlew assembleRelease
   pipx run apksigcopier==1.1.1 compare CyberJuke-<version>.apk --unsigned app/build/outputs/apk/release/*.apk
   ```
   `apksigcopier` calls `apksigner`, so put the SDK build-tools on `PATH` first; `diffoscope` shows what differs. Use a JDK 21 (CI uses Temurin; the F-Droid buildserver uses Debian's OpenJDK, which the check doesn't cover).
3. **Move the recipe** to the new version once both match: `versionName`, `versionCode`, and `commit:` (`git rev-parse v<version>^{commit}`), in a pull request here and in the merge request. `AllowedAPKSigningKeys` stays: it is the release certificate's SHA-256 (`apksigner verify --print-certs CyberJuke-<version>.apk`).
4. **Lint it**, if you have `fdroidserver`, in an fdroiddata checkout:
   ```bash
   cp docs/fdroid/io.github.iamandelib.cyberjuke.yml ../fdroiddata/metadata/
   cd ../fdroiddata
   fdroid readmeta && fdroid rewritemeta io.github.iamandelib.cyberjuke && fdroid lint io.github.iamandelib.cyberjuke
   fdroid build -v -l io.github.iamandelib.cyberjuke   # needs the Android SDK
   ```

## Things F-Droid's scanner checks that are already handled

- The app's own update check (Settings → Updates, github.com's latest-release page) never runs when F-Droid or another F-Droid client installed the app (detected from the installer package); those installs update through F-Droid.
- No Google Play Services, Firebase SDK or `google-services` plugin (Firebase Auth and Firestore are reached over plain HTTPS from the web code).
- No dependency-metadata block in the APK (`dependenciesInfo` is off in `android/app/build.gradle`).
- No prebuilt binaries in the repository besides the official Gradle wrapper JAR (its checksum is validated in CI).
- The version is literal in `android/app/build.gradle` (`versionCode`/`versionName`), so `AutoUpdateMode: Version` can pick up new tags.

## After inclusion

Each release made with the Release workflow creates a `v<version>` tag with a matching `fastlane/.../changelogs/<versionCode>.txt`. F-Droid's checkupdates bot notices the tag, adds the build entry, and publishes the GitHub-signed APK once its reproducible build matches.

Keep the release signing key safe: F-Droid users can only update with APKs signed by the key in `AllowedAPKSigningKeys`.
