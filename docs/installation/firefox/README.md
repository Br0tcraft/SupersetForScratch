# Install on Firefox

## 1. Download the extension

Download the project as a ZIP from GitHub and extract it somewhere you won't delete it by accident.

You can also clone the repository:

```sh
git clone https://github.com/Br0tcraft/SupersetForScratch.git
```

![Firefox add-on download](firefox-extension-download.png)

## 2. Open temporary extensions

Open Firefox's debugging page:

```text
about:debugging#/runtime/this-firefox
```

Click **Load Temporary Add-on**.

![Load temporary add-on](firefox-load-temporary.png)

## 3. Select the manifest

Select `manifest.json` inside the extracted project folder.

The extension should appear in the temporary add-ons list. Firefox may show an unsigned extension warning for this kind of local installation. That's expected for source builds.

## Updating

Open `about:debugging#/runtime/this-firefox`, find Superset For Scratch, and click **Reload** after updating the source files.
