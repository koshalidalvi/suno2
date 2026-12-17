/* SUNO — browser-based PDF listening library.
   Uses PDF.js and the browser's built-in SpeechSynthesis. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const DB_NAME = "suno-library-v1";
  const STORE = "books";
  let db, books = [], currentBook = null, pdfDoc = null, currentPage = 1;
  let pageTexts = [], utterance = null, isPlaying = false, sleepTimer = null;
  let currentChunk = 0, chunks = [], voices = [], activeView = "library";
  let speechGeneration = 0;

  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

  function openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  function dbAction(mode, action, value) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode), store = tx.objectStore(STORE);
      let req = action === "getAll" ? store.getAll() : action === "get" ? store.get(value) :
        action === "delete" ? store.delete(value) : store.put(value);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
  const toast = (message) => {
    $("toast").textContent = message; $("toast").classList.add("show");
    clearTimeout(toast.timer); toast.timer = setTimeout(() => $("toast").classList.remove("show"), 2800);
  };
  const cleanName = (name) => name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim() || "Untitled PDF";

  async function init() {
    // Attach all click handlers immediately. Do not make the upload button
    // wait for IndexedDB to finish opening (important on hosted deployments).
    async function init() {
    setupEvents();

    loadVoices();

    if ("speechSynthesis" in window) {
        speechSynthesis.onvoiceschanged = loadVoices;
        setTimeout(loadVoices, 250);
        setTimeout(loadVoices, 1000);
    }

    try {
        db = await openDB();
        books = await dbAction("readonly", "getAll");
    } catch (e) {
        console.error("Database error:", e);
        books = [];
        toast("Local storage could not be opened.");
    }

    renderLibrary();
}
  function setupEvents() {
    ["upload-trigger","welcome-upload","empty-upload"].forEach(id => {
      const button = $(id);
      if (button) button.addEventListener("click", () => {
        const picker = $("pdf-input");
        if (!picker) {
          console.error("SUNO: PDF file input element was not found.");
          toast("Upload control is unavailable. Please refresh the page.");
          return;
        }
        picker.click();
      });
    });
    $("pdf-input").addEventListener("change", handleFiles);
    $("back-library").addEventListener("click", closeReader);
    $("prev-page").addEventListener("click", () => renderPage(Math.max(1, currentPage-1)));
    $("next-page").addEventListener("click", () => renderPage(Math.min(pdfDoc?.numPages || 1, currentPage+1)));
    $("play-pause").addEventListener("click", togglePlayback);
    $("stop-audio").addEventListener("click", stopPlayback);
    $("restart-audio").addEventListener("click", () => { currentChunk=0; startSpeech(); });
    $("back-10").addEventListener("click", () => moveChunk(-1));
    $("forward-10").addEventListener("click", () => moveChunk(1));
    $("voice-select").addEventListener("change", () => { if(isPlaying) startSpeech(); });
    $("speed-select").addEventListener("change", () => { if(isPlaying) startSpeech(); });
    $("sleep-select").addEventListener("change", setSleepTimer);
    $("add-bookmark").addEventListener("click", addBookmark);
    $("search-text").addEventListener("click", searchText);
    $("find-text").addEventListener("keydown", e => { if(e.key==="Enter") searchText(); });
    document.querySelectorAll(".nav-item").forEach(btn => btn.addEventListener("click", () => switchView(btn.dataset.view)));
    window.addEventListener("beforeunload", saveProgress);
  }
  async function handleFiles(event) {
    const files = [...event.target.files]; $("pdf-input").value = "";
    for (const file of files) {
      if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) { toast("Please choose a PDF file."); continue; }
      try {
        const buffer = await file.arrayBuffer();
        const book = { id: makeId(), name: cleanName(file.name), fileName: file.name, data: buffer,
          addedAt: Date.now(), progress: 0, page: 1, bookmarks: [], pageTexts: [] };
        await dbAction("readwrite", "put", book); books.unshift(book);
        toast(`Added “${book.name}” to your library.`);
      } catch (e) { console.error(e); toast("That PDF could not be added."); }
    }
    renderLibrary();
    if (books.length && !currentBook && files.length === 1) openBook(books[0].id);
  }
  function renderLibrary() {
    const grid = $("book-grid"); grid.innerHTML = "";
    const visible = activeView === "recent" ? [...books].sort((a,b)=>(b.lastOpened||0)-(a.lastOpened||0)).filter(b=>b.lastOpened) :
      activeView === "bookmarks" ? books.filter(b => (b.bookmarks||[]).length) : books;
    $("page-title").textContent = activeView==="recent" ? "Recently played" : activeView==="bookmarks" ? "Your bookmarks" : "Your listening library";
    $("section-title").textContent = activeView==="recent" ? "Recently played" : activeView==="bookmarks" ? "Saved pages" : "Your books";
    $("book-count").textContent = `${visible.length} ${visible.length===1?"BOOK":"BOOKS"}`;
    $("welcome-card").classList.toggle("hidden", activeView!=="library");
    $("library-heading").classList.toggle("hidden", activeView!=="library" && visible.length===0);
    if (!visible.length) {
      const empty = document.createElement("div"); empty.className="empty-state";
      empty.innerHTML = `<div class="empty-icon">⌑</div><h3>${activeView==="bookmarks"?"No bookmarks yet.":activeView==="recent"?"Nothing played just yet.":"Your shelf is waiting."}</h3><p>${activeView==="library"?"Add a PDF and it will find a home here.":"Open a book and save a page or start listening."}</p><button class="text-button" id="empty-upload">＋ Add a PDF</button>`;
      grid.append(empty); $("empty-upload").onclick=()=>$("pdf-input").click(); return;
    }
    visible.forEach(book => {
      const card=document.createElement("article"); card.className="book-card";
      const cover=document.createElement("div"); cover.className="book-cover";
      const title=document.createElement("span"); title.textContent=book.name; cover.append(title);
      const meta=document.createElement("div"); meta.className="book-meta";
      const h=document.createElement("h3"); h.textContent=book.name;
      const p=document.createElement("p"); p.textContent=book.lastOpened ? `Last opened · ${new Date(book.lastOpened).toLocaleDateString()}` : "PDF · Ready to listen";
      const progress=document.createElement("div"); progress.className="book-progress";
      const fill=document.createElement("span"); fill.style.width=`${book.progress||0}%`; progress.append(fill);
      meta.append(h,p,progress); card.append(cover,meta); card.addEventListener("click",()=>openBook(book.id)); grid.append(card);
    });
  }
  function switchView(view) {
    activeView=view; document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
    $("reader").classList.add("hidden"); $("book-grid").classList.remove("hidden"); $("library-heading").classList.remove("hidden"); renderLibrary();
  }
  async function openBook(id) {
    const book=books.find(b=>b.id===id); if(!book)return;
    stopPlayback(); currentBook=book; currentPage=book.page||1; book.lastOpened=Date.now();
    $("reader").classList.remove("hidden"); $("welcome-card").classList.add("hidden");
    $("library-heading").classList.add("hidden"); $("book-grid").classList.add("hidden");
    $("doc-title").textContent=book.name; $("playing-title").textContent=book.name;
    $("playing-subtitle").textContent=book.fileName;
    $("reader-status").textContent="PREPARING YOUR BOOK";
    try {
      const loading=pdfjsLib.getDocument({data:book.data.slice(0)}); pdfDoc=await loading.promise;
      $("reader-status").textContent="READY TO LISTEN";
      if (!book.pageTexts || book.pageTexts.length!==pdfDoc.numPages) await extractText(book);
      pageTexts=book.pageTexts; buildChunksForPage(); await renderPage(currentPage);
      updateTranscript(); updateProgress(); await dbAction("readwrite","put",book);
    } catch(e) {
      console.error(e); $("reader-status").textContent="COULD NOT OPEN PDF";
      toast("Couldn't read this PDF. It may be password-protected or damaged.");
    }
  }
  async function extractText(book) {
    $("player-message").textContent="Reading the PDF text…";
    const extracted=[];
    for(let p=1;p<=pdfDoc.numPages;p++){
      const page=await pdfDoc.getPage(p), content=await page.getTextContent();
      extracted.push(content.items.map(item=>item.str).join(" ").replace(/\s+/g," ").trim());
    }
    book.pageTexts=extracted; pageTexts=extracted;
    $("player-message").textContent="PDF text is ready. Press play to listen.";
    await dbAction("readwrite","put",book);
  }
  async function renderPage(number) {
    if(!pdfDoc)return; currentPage=number;
    const page=await pdfDoc.getPage(number), viewport=page.getViewport({scale:1.35});
    const canvas=$("pdf-canvas"), context=canvas.getContext("2d");
    canvas.width=viewport.width; canvas.height=viewport.height;
    await page.render({canvasContext:context,viewport}).promise;
    $("page-indicator").textContent=`Page ${number} / ${pdfDoc.numPages}`;
    $("page-note").textContent=`Page ${number} of ${pdfDoc.numPages}`;
    $("page-progress").textContent=`Page ${number}`;
    buildChunksForPage(); updateTranscript(); updateProgress();
    if(currentBook){currentBook.page=number;currentBook.progress=Math.round((number/pdfDoc.numPages)*100);dbAction("readwrite","put",currentBook);}
  }
  function buildChunksForPage() {
    const text=pageTexts[currentPage-1]||"";
    // Keep speech chunks short enough to avoid browser speech-engine limits.
    chunks=(text.match(/[^.!?]+[.!?]+|[^.!?]+$/g)||[]).map(s=>s.trim()).filter(Boolean);
    currentChunk=0;
  }
  function updateTranscript() {
    const text=pageTexts[currentPage-1]||"No selectable text was found on this page. This may be a scanned PDF. Use OCR to read it.";
    $("transcript").textContent=text;
    $("player-message").textContent=text.startsWith("No selectable")?"This page may need OCR.":"Choose play to listen to this page.";
  }
  function loadVoices() {
    if(!("speechSynthesis" in window)) { $("voice-select").innerHTML="<option>Speech not supported</option>"; return; }
    voices=speechSynthesis.getVoices();
    const select=$("voice-select"); const previous=select.value;
    select.innerHTML="";
    if(!voices.length){select.innerHTML="<option value=''>Default browser voice</option>";return;}
    voices.forEach((voice,i)=>{const opt=document.createElement("option");opt.value=String(i);opt.textContent=`${voice.name} (${voice.lang})`;select.append(opt);});
    const preferred=voices.findIndex(v=>/^en/i.test(v.lang));
    select.value=previous && voices[Number(previous)] ? previous : String(Math.max(0,preferred));
  }
  function togglePlayback() {
    if(!currentBook){toast("Open a book first.");return;}
    if(!("speechSynthesis" in window)){toast("This browser does not support text-to-speech.");return;}
    if(isPlaying){speechSynthesis.pause();isPlaying=false;$("play-pause").textContent="▶";$("player-message").textContent="Paused. Press play to continue.";return;}
    if(speechSynthesis.paused){speechSynthesis.resume();isPlaying=true;$("play-pause").textContent="Ⅱ";return;}
    startSpeech();
  }
  function startSpeech() {
    if(!currentBook)return;
    if(!chunks.length){toast("No selectable text on this page. Try OCR for scanned PDFs.");return;}
    speechSynthesis.cancel(); speechGeneration++; const generation=speechGeneration;
    isPlaying=true; $("play-pause").textContent="Ⅱ"; $("reader-status").textContent="NOW PLAYING";
    const speakNext=()=>{
      if(generation!==speechGeneration || !isPlaying)return;
      if(currentChunk>=chunks.length){
        isPlaying=false;$("play-pause").textContent="▶";$("reader-status").textContent="PAGE FINISHED";
        $("player-message").textContent="This page is finished. Move to the next page to continue.";
        return;
      }
      utterance=new SpeechSynthesisUtterance(chunks[currentChunk]);
      const voice=voices[Number($("voice-select").value)]; if(voice)utterance.voice=voice;
      utterance.rate=Number($("speed-select").value)||1;
      utterance.onend=()=>{if(generation!==speechGeneration)return;currentChunk++;updateSpeechProgress();speakNext();};
      utterance.onerror=(e)=>{if(e.error!=="canceled"&&e.error!=="interrupted"){isPlaying=false;$("play-pause").textContent="▶";$("player-message").textContent="Speech playback stopped. Try another voice.";}};
      $("player-message").textContent=`Reading sentence ${currentChunk+1} of ${chunks.length}.`;
      speechSynthesis.speak(utterance);
    };
    speakNext();
  }
  function updateSpeechProgress() {
    const percent=chunks.length?Math.round(currentChunk/chunks.length*100):0;
    $("progress-fill").style.width=`${percent}%`; $("progress-label").textContent=`${percent}% of this page`;
    const transcript=$("transcript"); transcript.scrollTop=transcript.scrollHeight*(percent/100);
  }
  function stopPlayback() {
    speechGeneration++; if("speechSynthesis" in window)speechSynthesis.cancel();
    isPlaying=false;$("play-pause").textContent="▶";$("reader-status").textContent="READY TO LISTEN";
  }
  function moveChunk(direction) {
    if(!chunks.length)return;
    currentChunk=Math.max(0,Math.min(chunks.length-1,currentChunk+direction));
    startSpeech();
  }
  function updateProgress() {
    $("progress-fill").style.width="0%"; $("progress-label").textContent=`${currentBook?.progress||0}% complete`;
  }
  function setSleepTimer() {
    clearTimeout(sleepTimer); const minutes=Number($("sleep-select").value);
    if(minutes){sleepTimer=setTimeout(()=>{stopPlayback();$("sleep-select").value="0";toast("Sleep timer finished. Good night.");},minutes*60000);toast(`Sleep timer set for ${minutes} minutes.`);}
  }
  async function addBookmark() {
    if(!currentBook)return;
    currentBook.bookmarks=currentBook.bookmarks||[];
    if(!currentBook.bookmarks.includes(currentPage))currentBook.bookmarks.push(currentPage);
    await dbAction("readwrite","put",currentBook);toast(`Page ${currentPage} bookmarked.`);
    $("add-bookmark").textContent="★ Saved";
  }
  function searchText() {
    const query=$("find-text").value.trim(); if(!query||!currentBook)return;
    const found=pageTexts.findIndex(t=>t.toLowerCase().includes(query.toLowerCase()));
    if(found<0){toast("No match found in this book.");return;}
    renderPage(found+1).then(()=>{const text=pageTexts[found];const i=text.toLowerCase().indexOf(query.toLowerCase());$("transcript").textContent=text;});
  }
  function saveProgress() {
    if(currentBook && db){currentBook.page=currentPage;dbAction("readwrite","put",currentBook);}
  }
  function closeReader() {
    stopPlayback(); $("reader").classList.add("hidden"); $("book-grid").classList.remove("hidden");
    $("welcome-card").classList.toggle("hidden",activeView!=="library"); $("library-heading").classList.remove("hidden");
    currentBook=null;pdfDoc=null;renderLibrary();
  }

  // OCR one page at a time so large books do not overwhelm the browser.
  async function runOCRForCurrentPage() {
    if(!pdfDoc || !window.Tesseract)return;
    const page=await pdfDoc.getPage(currentPage), viewport=page.getViewport({scale:2});
    const canvas=document.createElement("canvas");canvas.width=viewport.width;canvas.height=viewport.height;
    await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
    $("player-message").textContent="Recognising text on this page…";
    const result=await Tesseract.recognize(canvas,"eng");
    const recognised=result.data.text.trim();
    if(recognised){pageTexts[currentPage-1]=recognised;currentBook.pageTexts=pageTexts;await dbAction("readwrite","put",currentBook);updateTranscript();buildChunksForPage();toast("OCR complete for this page.");}
    else toast("Couldn't recognise text on this page.");
  }
  // Expose a small helper in the UI console for optional OCR use in this first release.
  window.sunoOCRCurrentPage=runOCRForCurrentPage;
  init();
})();
