# SUNO — Every book has a voice

A browser-based PDF listening library. Upload PDFs, view pages, extract selectable text, and listen using your browser's built-in text-to-speech.

## Run locally in VS Code

1. Extract the ZIP file.
2. Open the extracted `SUNO` folder in VS Code.
3. Install the **Live Server** extension if you don't already have it.
4. Right-click `index.html` and choose **Open with Live Server**.
5. Your browser will open SUNO.

You need an internet connection on first load for the PDF.js, Tesseract.js and Google Fonts CDN resources.

## Features in this starter build

- Upload and store PDF files in IndexedDB on this device.
- PDF page preview with previous/next navigation.
- Extract selectable PDF text page by page.
- Browser text-to-speech with available system voices and speed selection.
- Play, pause, resume, stop, restart, and sentence-step controls.
- Page bookmarks, library, recent list and reading progress.
- Sleep timer.
- Text search across extracted pages.
- OCR for the currently displayed page.

## OCR

If a page is a scanned image and has no selectable text, open the browser developer console (F12) and run:

```js
sunoOCRCurrentPage()
```

This runs OCR on the currently displayed page (English language model). The OCR library downloads its language data when first used.

## Important notes

- Speech voices come from the browser/device. Available voices and quality vary.
- This app speaks the current PDF page. Use the page arrows to move through a book.
- Browser speech synthesis is not a downloadable audiobook file and may stop if the browser tab/device sleeps.
- Files and progress are stored locally in this browser profile. They are not synced to other devices.
- Password-protected PDFs and some unusual PDFs may not open.
- This first release uses online CDN libraries; an internet connection is required.

## Project structure

```text
SUNO/
├── index.html
├── style.css
├── README.md
└── js/
    └── app.js
```


## Vercel upload-button fix

This build attaches the page's event handlers immediately, before waiting for
IndexedDB initialisation. This prevents the upload buttons from appearing
unresponsive if browser storage initialisation is delayed during page startup.
