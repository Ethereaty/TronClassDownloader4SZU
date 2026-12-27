# Changelog

This project follows [Semantic Versioning](https://semver.org/).

## 2.1.2 · 2026-09-02

- Fixed a batch download issue in Edge. When Tampermonkey cannot save a given file extension directly, the extension now opens the download instead of relying on a page popup.
- The progress message distinguishes files handed to Edge from completed downloads.

## 2.1.1 · 2026-09-02

First public version.

- Listed courses and attachments on Shenzhen University’s TronClass site.
- Used original files when the instructor permitted downloads and offered PDF previews when originals were unavailable.
- Supported single files, selected files and whole lists.
- Handed unsupported transfers to the browser.
- Checked the platform’s `allow_download` flag for originals and used the existing login session without saving credentials or cookies.
