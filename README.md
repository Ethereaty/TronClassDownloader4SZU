# TronClassDownloader4SZU

A Tampermonkey userscript for saving course attachments from [Shenzhen University’s TronClass site](https://lms.szu.edu.cn/). Choose a single attachment or select several files from a course. The script uses the browser session you already have open.

Only save files you are allowed to keep. Follow the instructor’s sharing terms and the university’s rules. Do not redistribute copyrighted course materials.

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/) in Edge or Chrome. Enable user scripts if your browser asks.
2. Open the [userscript](https://raw.githubusercontent.com/Ethereaty/TronClassDownloader4SZU/main/TronClassDownloader4SZU.user.js) and review its permissions before selecting **Install**. If the installer does not open, copy the entire [source file](TronClassDownloader4SZU.user.js) into a new Tampermonkey script and save it.
3. Sign in to TronClass as usual and refresh the course page. The update URL points to the same file on this repository’s main branch.

## Save course files

The in-page controls use the language of the campus service. The steps below identify the controls by position and function.

1. From the dashboard or a course page, open the book button in the lower right.
2. Choose a course from the list. Use the button beside it to load the available files.
3. Use the button at the end of a row for a single file, or tick several rows and use the download button beside the selection count. The checkbox above the list selects all rows.
4. Check the browser’s download history. Files handed to the browser may still require confirmation.

An original file such as a PPTX or DOCX is requested only when the platform reports `allow_download: true` and provides a valid file identifier. If an original is unavailable, the script can offer the platform’s PDF preview where permitted. The separate button on an open PDF preview saves only the preview.

## Troubleshooting

**The saved file is a PDF.** Check whether the row offered an original file. If TronClass did not supply an original download URL, the available copy may be a PDF.

**The panel is missing.** Check that Tampermonkey and this script are enabled. Refresh a supported course, dashboard or preview page on `lms.szu.edu.cn`.

**Only the first file appeared.** Update the script, refresh the page and check the browser’s downloads and site-specific download prompts. An extension handoff does not guarantee a completed transfer.

The original checks covered Edge with Tampermonkey. Chrome is expected to work. Firefox and Safari have not been verified. Changes to the campus platform can affect the script.

## Privacy and maintenance

The script does not store passwords or cookies or sign users in automatically. It uses the current session to request course lists, activities and attachments. Keep private course data out of public issues.

Ethereaty developed the script with ChatGPT assistance. See the [contribution guide](CONTRIBUTING.md), [security policy](SECURITY.md), [change log](CHANGELOG.md) and [MIT license](LICENSE).
