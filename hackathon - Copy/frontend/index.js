/**
 * ══════════════════════════════════════════════
 * index.js — ETH BUILDER
 * Handles: UI interactions, drag & drop, upload logic,
 *          file list rendering, toast notifications
 * ══════════════════════════════════════════════
 *
 * 🔧 SETUP: Set your backend API URL below.
 * Your backend must expose POST /upload
 * (see server.js for the Node.js backend)
 */

// ─── CONFIG ───────────────────────────────────
// TODO: Replace with your deployed backend URL
const API_BASE_URL = "http://127.0.0.1:3001";

// Allowed file types
const ALLOWED_TYPES = ["image/jpeg", "image/png", "application/pdf"];
const ALLOWED_EXTS  = [".jpg", ".jpeg", ".png", ".pdf"];
const MAX_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

// ─── STATE ────────────────────────────────────
let currentUser    = null;   // Firebase user object
let selectedFile   = null;   // File chosen for upload
let unsubscribeFiles = null; // Firestore real-time listener

// ─── DOM REFS ─────────────────────────────────
const authOverlay   = document.getElementById("auth-overlay");
const app           = document.getElementById("app");
const signinBtn     = document.getElementById("google-signin-btn");
const signoutBtn    = document.getElementById("signout-btn");
const userAvatar    = document.getElementById("user-avatar");
const userName      = document.getElementById("user-name");
const navbar        = document.getElementById("navbar");
const dropZone      = document.getElementById("drop-zone");
const fileInput     = document.getElementById("file-input");
const dropBrowse    = document.getElementById("drop-browse");
const filePreview   = document.getElementById("file-preview");
const previewName   = document.getElementById("preview-name");
const previewMeta   = document.getElementById("preview-meta");
const previewIcon   = document.getElementById("preview-icon");
const previewRemove = document.getElementById("preview-remove");
const progressWrap  = document.getElementById("progress-wrap");
const progressFill  = document.getElementById("progress-fill");
const progressLabel = document.getElementById("progress-label");
const uploadBtn     = document.getElementById("upload-btn");
const uploadBtnText = document.getElementById("upload-btn-text");
const filesGrid     = document.getElementById("files-grid");
const filesEmpty    = document.getElementById("files-empty");
const filesLoading  = document.getElementById("files-loading");
const toastContainer= document.getElementById("toast-container");

// ══════════════════════════════════════════════
// 1. AUTH HANDLERS
// ══════════════════════════════════════════════

// Listen for auth state changes (defined in firebase.js)
onAuthStateChange(
  (user) => handleLogin(user),
  ()     => handleLogout()
);

/** User signed in */
function handleLogin(user) {
  currentUser = user;

  // Update UI
  authOverlay.classList.add("hidden");
  app.classList.remove("hidden");
  userAvatar.src = user.photoURL || "";
  userName.textContent = user.displayName?.split(" ")[0] || user.email;

  // Trigger scroll reveals for hero
  setTimeout(() => triggerReveal(), 100);

  // Load files via real-time listener
  loadUserFiles(user.uid);
}

/** User signed out */
function handleLogout() {
  currentUser = null;

  // Stop Firestore listener
  if (unsubscribeFiles) unsubscribeFiles();

  // Reset UI
  app.classList.add("hidden");
  authOverlay.classList.remove("hidden");
  filesGrid.innerHTML = "";
  resetUploadUI();
}

// Google sign-in button
signinBtn.addEventListener("click", async () => {
  signinBtn.textContent = "Signing in…";
  signinBtn.disabled = true;
  try {
    await signInWithGoogle();
    // onAuthStateChanged handles the rest
  } catch (err) {
    signinBtn.innerHTML = `
      <svg class="google-icon" viewBox="0 0 24 24" width="20" height="20">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/>
        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
      </svg>
      Continue with Google`;
    signinBtn.disabled = false;
    showToast("Sign-in failed. Please try again.", "error");
  }
});

// Sign out button
signoutBtn.addEventListener("click", async () => {
  try {
    await signOutUser();
    showToast("Signed out successfully.", "success");
  } catch {
    showToast("Sign-out failed.", "error");
  }
});

// ══════════════════════════════════════════════
// 2. DRAG & DROP + FILE SELECTION
// ══════════════════════════════════════════════

// Click on "browse" text → open file picker
dropBrowse.addEventListener("click", (e) => {
  e.stopPropagation();
  fileInput.click();
});

// File chosen via input
fileInput.addEventListener("change", () => {
  if (fileInput.files.length > 0) {
    handleFileSelect(fileInput.files[0]);
  }
});

// Drag events
dropZone.addEventListener("dragenter", (e) => { e.preventDefault(); dropZone.classList.add("dragover"); });
dropZone.addEventListener("dragover",  (e) => { e.preventDefault(); dropZone.classList.add("dragover"); });
dropZone.addEventListener("dragleave", (e) => { e.preventDefault(); dropZone.classList.remove("dragover"); });
dropZone.addEventListener("drop",      (e) => {
  e.preventDefault();
  dropZone.classList.remove("dragover");
  const files = e.dataTransfer.files;
  if (files.length > 0) handleFileSelect(files[0]);
});

/** Validate and set selected file */
function handleFileSelect(file) {
  // Validate type
  if (!ALLOWED_TYPES.includes(file.type)) {
    showToast(`Invalid file type. Please upload JPG, PNG, or PDF.`, "error");
    return;
  }
  // Validate size
  if (file.size > MAX_SIZE_BYTES) {
    showToast(`File too large. Maximum size is 50 MB.`, "error");
    return;
  }

  selectedFile = file;
  showFilePreview(file);
  enableUploadBtn();
}

/** Show the preview card */
function showFilePreview(file) {
  const ext = getExtension(file.name).toUpperCase();
  const icons = { JPG: "🖼️", JPEG: "🖼️", PNG: "🖼️", PDF: "📄" };

  previewIcon.textContent = icons[ext] || "📁";
  previewName.textContent = file.name;
  previewMeta.textContent = `${ext} · ${formatSize(file.size)}`;

  filePreview.classList.remove("hidden");
  dropZone.style.display = "none";
}

/** Remove selected file */
previewRemove.addEventListener("click", resetUploadUI);

function resetUploadUI() {
  selectedFile = null;
  fileInput.value = "";
  filePreview.classList.add("hidden");
  progressWrap.classList.add("hidden");
  dropZone.style.display = "";
  uploadBtn.disabled = true;
  uploadBtnText.textContent = "Select a file first";
  setProgress(0);
}

function enableUploadBtn() {
  uploadBtn.disabled = false;
  uploadBtnText.textContent = "Upload Blueprint";
}

// ══════════════════════════════════════════════
// 3. FILE UPLOAD
// ══════════════════════════════════════════════

uploadBtn.addEventListener("click", handleUpload);

async function handleUpload() {
  if (!selectedFile || !currentUser) return;

  // Show progress
  progressWrap.classList.remove("hidden");
  uploadBtn.disabled = true;
  uploadBtnText.textContent = "Uploading…";
  setProgress(5, "Preparing upload…");

  try {
    // Build FormData for backend
    const formData = new FormData();
    formData.append("file", selectedFile);
    formData.append("userId", currentUser.uid);

    setProgress(20, "Sending to server…");

    // POST to backend — backend uploads to Dropbox
    // (Dropbox token is NEVER exposed to frontend)
    const response = await fetch(`${API_BASE_URL}/upload`, {
      method: "POST",
      headers: {
        // Pass Firebase ID token for backend verification
        "Authorization": `Bearer ${await currentUser.getIdToken()}`
      },
      body: formData
    });

    setProgress(75, "Storing in Dropbox…");

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.message || "Upload failed.");
    }

    const { url } = await response.json();
    setProgress(90, "Saving metadata…");

    // Save metadata to Firestore
    await saveFileMetadata(currentUser.uid, {
      name:       selectedFile.name,
      type:       getExtension(selectedFile.name).toUpperCase(),
      size:       selectedFile.size,
      dropboxUrl: url
    });

    setProgress(100, "Done!");

    showToast(`"${selectedFile.name}" uploaded successfully!`, "success");

    // Reset upload UI after short delay
    setTimeout(() => {
      resetUploadUI();
      // Scroll to files section
      document.getElementById("files-section").scrollIntoView({ behavior: "smooth" });
    }, 800);

  } catch (err) {
    console.error("[Upload] Error:", err);
    showToast(err.message || "Upload failed. Please try again.", "error");
    uploadBtn.disabled = false;
    uploadBtnText.textContent = "Retry Upload";
    setProgress(0);
  }
}

/** Update progress bar */
function setProgress(percent, label = "") {
  progressFill.style.width = `${percent}%`;
  if (label) progressLabel.textContent = label;
}

// ══════════════════════════════════════════════
// 4. FILES LIST (Real-time from Firestore)
// ══════════════════════════════════════════════

function loadUserFiles(userId) {
  filesLoading.classList.remove("hidden");
  filesEmpty.classList.add("hidden");
  filesGrid.innerHTML = "";
  filesGrid.appendChild(filesLoading);

  // Real-time listener — auto-updates on changes
  unsubscribeFiles = listenToUserFiles(userId, (files) => {
    renderFiles(files);
  });
}

function renderFiles(files) {
  // Clear grid (keep the loading & empty elements)
  const cards = filesGrid.querySelectorAll(".file-card");
  cards.forEach(c => c.remove());

  filesLoading.classList.add("hidden");

  if (files.length === 0) {
    filesEmpty.classList.remove("hidden");
    return;
  }

  filesEmpty.classList.add("hidden");

  files.forEach((file, index) => {
    const card = buildFileCard(file, index);
    filesGrid.appendChild(card);
  });
}
/**
 * REPLACE the buildFileCard function in your index.js
 * Also ADD the convert3D functions below it.
 * Find: function buildFileCard(file, index) {
 * Replace everything until the next function with this code.
 */

// ══════════════════════════════════════════════
// FILE CARD — with Convert to 3D button
// ══════════════════════════════════════════════
function buildFileCard(file, index) {
  const ext   = file.type || getExtension(file.name || "");
  const icons = { JPG: "🖼️", JPEG: "🖼️", PNG: "🖼️", PDF: "📄" };
  const icon  = icons[ext.toUpperCase()] || "📁";

  let dateStr = "Just now";
  if (file.createdAt?.toDate) {
    dateStr = file.createdAt.toDate().toLocaleDateString("en-US", {
      month: "short", day: "numeric", year: "numeric"
    });
  }

  const card = document.createElement("div");
  card.className = "file-card";
  card.style.animationDelay = `${index * 0.07}s`;
  card.id = `card-${file.id}`;

  card.innerHTML = `
    <div class="file-card-icon">${icon}</div>
    <span class="file-card-badge">${ext}</span>
    <p class="file-card-name">${escapeHtml(file.name)}</p>
    <p class="file-card-meta">${formatSize(file.size)} &nbsp;·&nbsp; ${dateStr}</p>
    <div class="file-card-actions">
      <a
        class="btn-download"
        href="${escapeHtml(file.dropboxUrl)}"
        target="_blank"
        rel="noopener noreferrer"
      >
        ↓ Download
      </a>
      <button
        class="btn-convert"
        id="convert-btn-${file.id}"
        onclick="startConvert3D('${file.id}', '${escapeHtml(file.dropboxUrl)}', '${escapeHtml(file.name)}')"
        title="Convert to 3D Model"
      >
        ⬡ Convert to 3D
      </button>
    </div>

    <!-- Progress shown during conversion -->
    <div class="convert-progress hidden" id="convert-progress-${file.id}">
      <div class="convert-bar-bg">
        <div class="convert-bar-fill" id="convert-bar-${file.id}"></div>
      </div>
      <span class="convert-label" id="convert-label-${file.id}">Processing…</span>
    </div>

    <!-- Result shown after conversion -->
    <div class="convert-result hidden" id="convert-result-${file.id}">
      <div class="result-actions">
        <button
          class="btn-preview"
          id="preview-btn-${file.id}"
          onclick="openPreview('${file.id}')"
        >
          👁 Preview 3D (Free)
        </button>
        <button
          class="btn-download-3d"
          id="download3d-btn-${file.id}"
          onclick="triggerDownloadPayment('${file.id}', '${escapeHtml(file.name)}')"
        >
          ↓ Download 3D — ₹499
        </button>
      </div>
    </div>
  `;

  return card;
}

// ══════════════════════════════════════════════
// CONVERT TO 3D FLOW
// ══════════════════════════════════════════════

// Store generated obj filenames per file card
const convertedModels = {}; // { fileId: objFileName }

async function startConvert3D(fileId, dropboxUrl, fileName) {
  const convertBtn     = document.getElementById(`convert-btn-${fileId}`);
  const progressWrap   = document.getElementById(`convert-progress-${fileId}`);
  const barFill        = document.getElementById(`convert-bar-${fileId}`);
  const label          = document.getElementById(`convert-label-${fileId}`);
  const resultDiv      = document.getElementById(`convert-result-${fileId}`);

  // Disable button, show progress
  convertBtn.disabled = true;
  convertBtn.textContent = "Converting…";
  progressWrap.classList.remove("hidden");
  resultDiv.classList.add("hidden");

  const steps = [
    { pct: 10, msg: "Sending to OpenCV…" },
    { pct: 30, msg: "Detecting edges…" },
    { pct: 55, msg: "Extracting contours…" },
    { pct: 75, msg: "Building 3D model…" },
    { pct: 90, msg: "Finalizing .obj file…" }
  ];

  // Animate progress steps
  let stepIndex = 0;
  const stepInterval = setInterval(() => {
    if (stepIndex < steps.length) {
      const s = steps[stepIndex];
      barFill.style.width = s.pct + "%";
      label.textContent   = s.msg;
      stepIndex++;
    }
  }, 1200);

  try {
    const token = await currentUser.getIdToken();

    const response = await fetch(`${API_BASE_URL}/convert-3d`, {
      method: "POST",
      headers: {
        "Content-Type":  "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify({
        fileUrl:  dropboxUrl,
        fileName: fileName,
        userId:   currentUser.uid
      })
    });

    clearInterval(stepInterval);

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.message || "Conversion failed");
    }

    const data = await response.json();
    console.log("[Convert3D] Success:", data);

    // Store the obj filename for this card
    convertedModels[fileId] = {
      objFileName: data.objFileName,
      origName:    fileName
    };

    // Complete progress bar
    barFill.style.width = "100%";
    label.textContent   = `Done! ${data.contoursFound} structures detected.`;

    // Show result buttons after short delay
    setTimeout(() => {
      progressWrap.classList.add("hidden");
      resultDiv.classList.remove("hidden");
      convertBtn.textContent = "⬡ Reconvert";
      convertBtn.disabled    = false;
      showToast(`3D model ready for "${fileName}"! 🎉`, "success");
    }, 800);

  } catch (err) {
    clearInterval(stepInterval);
    console.error("[Convert3D] Error:", err);
    barFill.style.width = "0%";
    label.textContent   = "Conversion failed.";
    convertBtn.textContent = "⬡ Convert to 3D";
    convertBtn.disabled    = false;
    showToast(err.message || "3D conversion failed. Make sure Python API is running.", "error");
  }
}

// ── Open free 3D preview ──────────────────────
function openPreview(fileId) {
  const model = convertedModels[fileId];
  if (!model) { showToast("Convert the file first.", "error"); return; }

  const params = new URLSearchParams({
    obj:    model.objFileName,
    name:   model.origName,
    userId: currentUser.uid,
    api:    API_BASE_URL
  });

  // Open viewer in new tab (free preview — no payment)
  window.open(`${API_BASE_URL}/viewer.html?${params.toString()}`, "_blank");
}

// ── Download 3D (triggers Razorpay) ──────────
function triggerDownloadPayment(fileId, fileName) {
  const model = convertedModels[fileId];
  if (!model) { showToast("Convert the file first.", "error"); return; }

  // Calls initiateDownloadPayment() from payment.js
  initiateDownloadPayment({
    objFileName:  model.objFileName,
    originalName: model.origName,
    userId:       currentUser.uid,
    userEmail:    currentUser.email,
    userName:     currentUser.displayName
  });
}

// ══════════════════════════════════════════════
// LISTEN FOR DOWNLOAD REQUEST FROM VIEWER WINDOW
// (when user clicks Download inside viewer.html)
// ══════════════════════════════════════════════
window.addEventListener("message", (event) => {
  if (event.data?.type === "REQUEST_DOWNLOAD") {
    const { objFileName, origName, userId } = event.data;
    initiateDownloadPayment({
      objFileName,
      originalName: origName,
      userId,
      userEmail:    currentUser.email,
      userName:     currentUser.displayName
    });
  }
});

// ══════════════════════════════════════════════
// 5. TOAST NOTIFICATIONS
// ══════════════════════════════════════════════

/**
 * Show a toast notification.
 * @param {string} message
 * @param {"info"|"success"|"error"} type
 * @param {number} duration - ms before auto-dismiss
 */
function showToast(message, type = "info", duration = 4000) {
  const icons = { info: "ℹ️", success: "✓", error: "✕" };
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.innerHTML = `<span>${icons[type]}</span> <span>${escapeHtml(message)}</span>`;
  toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("exit");
    toast.addEventListener("animationend", () => toast.remove());
  }, duration);
}

// ══════════════════════════════════════════════
// 6. SCROLL ANIMATIONS (IntersectionObserver)
// ══════════════════════════════════════════════

function triggerReveal() {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add("visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });

  document.querySelectorAll(".reveal").forEach(el => observer.observe(el));
}

// Navbar scroll effect
window.addEventListener("scroll", () => {
  if (window.scrollY > 40) {
    navbar.classList.add("scrolled");
  } else {
    navbar.classList.remove("scrolled");
  }
}, { passive: true });

// ══════════════════════════════════════════════
// 7. UTILITY FUNCTIONS
// ══════════════════════════════════════════════

function formatSize(bytes) {
  if (!bytes) return "Unknown size";
  if (bytes < 1024)        return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getExtension(filename) {
  return filename.split(".").pop() || "";
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

/**
 * 🔮 FUTURE SCOPE (commented):
 * This module will eventually send blueprint files to
 * an OpenCV-powered API endpoint that converts 2D blueprints
 * into 3D model files (.obj, .gltf) for viewing in Three.js.
 *
 * async function convertTo3D(dropboxUrl) {
 *   const res = await fetch(`${API_BASE_URL}/convert-3d`, {
 *     method: "POST",
 *     body: JSON.stringify({ url: dropboxUrl }),
 *     headers: { "Content-Type": "application/json" }
 *   });
 *   const { modelUrl } = await res.json();
 *   return modelUrl;
 * }
 */
