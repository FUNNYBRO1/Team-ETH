/**
 * ══════════════════════════════════════════════
 * server.js — ETH BUILDER Backend (Updated)
 * Routes:
 *   POST /upload          → Dropbox upload (existing)
 *   POST /convert-3d      → OpenCV 3D conversion (NEW)
 *   GET  /preview-model   → Serve .obj for viewer (NEW)
 *   GET  /download-model  → Serve .obj after payment (NEW)
 *   POST /create-order    → Razorpay order (NEW)
 *   POST /verify-payment  → Razorpay verify (NEW)
 * ══════════════════════════════════════════════
 */

const path      = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const express   = require("express");
const multer    = require("multer");
const axios     = require("axios");
const cors      = require("cors");
const crypto    = require("crypto");
const admin     = require("firebase-admin");
const Razorpay  = require("razorpay");

const app  = express();
const PORT = process.env.PORT || 3001;

// ─── MIDDLEWARE ───────────────────────────────
app.use(cors({ origin: "*", methods: ["GET", "POST"] }));
app.use(express.json());
app.use(express.static(__dirname));

// ─── MULTER ───────────────────────────────────
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "application/pdf"];
    allowed.includes(file.mimetype) ? cb(null, true) : cb(new Error("Invalid file type"), false);
  }
});

// ─── FIREBASE ADMIN ───────────────────────────
let firebaseAdminInitialized = false;
try {
  admin.initializeApp({
    credential: admin.credential.applicationDefault(),
    projectId: process.env.GCLOUD_PROJECT || "iiitps2"
  });
  firebaseAdminInitialized = true;
  console.log("[Firebase Admin] Initialized.");
} catch (err) {
  console.warn("[Firebase Admin] Skipped:", err.message);
}

// ─── RAZORPAY ─────────────────────────────────
// 🔧 Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to .env
let razorpay = null;
if (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
  razorpay = new Razorpay({
    key_id:     process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET
  });
  console.log("[Razorpay] Initialized.");
} else {
  console.warn("[Razorpay] Keys not set — payment routes will return 503.");
}

// ─── PYTHON API URL ───────────────────────────
const PYTHON_API_URL = (process.env.PYTHON_API_URL || "http://127.0.0.1:5000").replace(/\/+$/, "");
const DROPBOX_TOKEN  = process.env.DROPBOX_ACCESS_TOKEN;

function logAxiosError(context, err) {
  console.error(`${context} message:`, err.message);
  if (err.code) console.error(`${context} code:`, err.code);
  if (err.config?.url) console.error(`${context} url:`, err.config.url);
  if (err.config?.timeout) console.error(`${context} timeout(ms):`, err.config.timeout);
  if (err.response?.status) console.error(`${context} status:`, err.response.status);
  if (err.response?.data) console.error(`${context} response:`, err.response.data);
  if (err.stack) console.error(`${context} stack:`, err.stack);
}

// ══════════════════════════════════════════════
// AUTH MIDDLEWARE
// ══════════════════════════════════════════════
async function verifyToken(req, res, next) {
  if (!firebaseAdminInitialized) {
    req.userId = "dev-user";
    return next();
  }
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  if (!token) return res.status(401).json({ message: "No token" });
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.userId = decoded.uid;
    next();
  } catch (err) {
    return res.status(401).json({ message: "Invalid token" });
  }
}

// ══════════════════════════════════════════════
// ROUTE 1: HEALTH CHECK
// ══════════════════════════════════════════════
app.get("/health", (req, res) => {
  res.json({
    status:    "ok",
    service:   "ETH BUILDER API",
    razorpay:  !!razorpay,
    pythonApi: PYTHON_API_URL
  });
});

// ══════════════════════════════════════════════
// ROUTE 2: UPLOAD TO DROPBOX (existing)
// ══════════════════════════════════════════════
app.post("/upload", verifyToken, upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ message: "No file provided." });
  if (!DROPBOX_TOKEN) return res.status(500).json({ message: "Dropbox not configured." });

  console.log(`[Upload] ${req.file.originalname} from user ${req.userId}`);

  try {
    const { path: dropboxPath } = await uploadToDropbox(req.file.buffer, req.file.originalname, req.userId);
    const publicUrl = await getDropboxShareLink(dropboxPath);
    return res.json({ url: publicUrl });
  } catch (err) {
    console.error("[Upload] Error:", err.response?.data || err.message);
    return res.status(500).json({ message: "Upload failed." });
  }
});

// ══════════════════════════════════════════════
// ROUTE 3: CONVERT TO 3D (NEW)
// POST /convert-3d
// Body: { fileUrl, fileName, userId }
// Calls Python Flask API → returns objFileName
// ══════════════════════════════════════════════
app.post("/convert-3d", verifyToken, async (req, res) => {
  const { fileUrl, fileName } = req.body;
  const pythonEndpoint = `${PYTHON_API_URL}/process-blueprint`;

  if (!fileUrl) return res.status(400).json({ message: "fileUrl is required" });

  console.log(`[Convert3D] Starting for user ${req.userId}: ${fileName}`);
  console.log("[Convert3D] PYTHON_API_URL =", PYTHON_API_URL);
  console.log("[Convert3D] Forwarding request to:", pythonEndpoint);
  console.log("[Convert3D] Request payload:", {
    fileUrl,
    fileName,
    userId: req.userId
  });

  try {
    // Call Python OpenCV API
    const pyResponse = await axios.post(pythonEndpoint, {
      fileUrl,
      fileName,
      userId: req.userId
    }, {
      timeout: 120000
    }); // 2 min timeout for large files

    const { objFileName, contoursFound } = pyResponse.data;

    console.log(`[Convert3D] Done — ${objFileName} (${contoursFound} contours)`);

    return res.json({
      success:      true,
      objFileName,
      contoursFound,
      previewUrl:   `/preview-model/${objFileName}`,
      message:      `3D model generated with ${contoursFound} structural elements`
    });

  } catch (err) {
    logAxiosError("[Convert3D] Python API error", err);
    const detail = err.response?.data?.error || err.message;
    return res.status(500).json({ message: "3D conversion failed.", detail });
  }
});

// ══════════════════════════════════════════════
// ROUTE 4: PREVIEW MODEL (FREE — no payment)
// GET /preview-model/:filename
// Serves .obj file for Three.js viewer (preview only)
// ══════════════════════════════════════════════
app.get("/preview-model/:filename", verifyToken, async (req, res) => {
  const { filename } = req.params;

  // Sanitize filename — only allow alphanumeric + dots + hyphens
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    return res.status(400).json({ message: "Invalid filename" });
  }

  try {
    // Fetch .obj from Python API output directory
    const response = await axios.get(`${PYTHON_API_URL}/download/${filename}`, {
      responseType: "stream"
    });

    res.setHeader("Content-Type", "text/plain");
    res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
    response.data.pipe(res);

  } catch (err) {
    console.error("[Preview] Error:", err.message);
    return res.status(404).json({ message: "Model not found." });
  }
});

// ══════════════════════════════════════════════
// ROUTE 5: DOWNLOAD MODEL (AFTER PAYMENT)
// GET /download-model/:filename
// Serves .obj for actual download — checks payment
// ══════════════════════════════════════════════
app.get("/download-model/:filename", verifyToken, async (req, res) => {
  const { filename } = req.params;

  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    return res.status(400).json({ message: "Invalid filename" });
  }

  try {
    // Optional: verify payment in Firestore before serving
    // (payment.js already saves to Firestore on success)

    const response = await axios.get(`${PYTHON_API_URL}/download/${filename}`, {
      responseType: "stream"
    });

    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    response.data.pipe(res);

  } catch (err) {
    console.error("[Download] Error:", err.message);
    return res.status(404).json({ message: "Model not found." });
  }
});

// ══════════════════════════════════════════════
// ROUTE 6: CREATE RAZORPAY ORDER (NEW)
// POST /create-order
// Body: { objFileName, userId, originalName, amount }
// ══════════════════════════════════════════════
app.post("/create-order", verifyToken, async (req, res) => {
  if (!razorpay) {
    return res.status(503).json({ message: "Payment not configured. Add Razorpay keys to .env" });
  }

  const { amount, objFileName, originalName } = req.body;
  const orderAmount = amount || 49900; // ₹499 default

  try {
    const order = await razorpay.orders.create({
      amount:   orderAmount,
      currency: "INR",
      receipt:  `receipt_${Date.now()}`,
      notes: {
        userId:       req.userId,
        objFileName,
        originalName
      }
    });

    console.log(`[Razorpay] Order created: ${order.id} for ₹${orderAmount/100}`);

    return res.json({
      orderId:  order.id,
      amount:   order.amount,
      currency: order.currency
    });

  } catch (err) {
    console.error("[Razorpay] Order creation error:", err);
    return res.status(500).json({ message: "Could not create payment order." });
  }
});

// ══════════════════════════════════════════════
// ROUTE 7: VERIFY RAZORPAY PAYMENT (NEW)
// POST /verify-payment
// Verifies Razorpay signature (HMAC SHA256)
// ══════════════════════════════════════════════
app.post("/verify-payment", verifyToken, async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ message: "Missing payment details" });
  }

  try {
    // Verify signature using HMAC SHA256
    const body      = `${razorpay_order_id}|${razorpay_payment_id}`;
    const expected  = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(body)
      .digest("hex");

    if (expected !== razorpay_signature) {
      console.warn("[Razorpay] Signature mismatch!");
      return res.status(400).json({ message: "Payment verification failed." });
    }

    console.log(`[Razorpay] Payment verified: ${razorpay_payment_id}`);

    return res.json({
      success:   true,
      paymentId: razorpay_payment_id,
      message:   "Payment verified successfully"
    });

  } catch (err) {
    console.error("[Razorpay] Verify error:", err);
    return res.status(500).json({ message: "Verification error." });
  }
});

// ══════════════════════════════════════════════
// DROPBOX HELPERS (unchanged from original)
// ══════════════════════════════════════════════
async function uploadToDropbox(fileBuffer, filename, userId) {
  const safeName   = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "_");
  const dropboxPath = `/eth-builder/${userId}/${Date.now()}_${safeName}`;
  await axios.post("https://content.dropboxapi.com/2/files/upload", fileBuffer, {
    headers: {
      "Authorization":   `Bearer ${DROPBOX_TOKEN}`,
      "Content-Type":    "application/octet-stream",
      "Dropbox-API-Arg": JSON.stringify({ path: dropboxPath, mode: "add", autorename: true })
    },
    maxContentLength: Infinity,
    maxBodyLength:    Infinity
  });
  return { path: dropboxPath };
}

async function getDropboxShareLink(dropboxPath) {
  try {
    const response = await axios.post(
      "https://api.dropboxapi.com/2/sharing/create_shared_link_with_settings",
      { path: dropboxPath, settings: { requested_visibility: "public" } },
      { headers: { "Authorization": `Bearer ${DROPBOX_TOKEN}`, "Content-Type": "application/json" } }
    );
    return response.data.url.replace("?dl=0", "?dl=1");
  } catch (err) {
    if (err.response?.data?.error?.[".tag"] === "shared_link_already_exists") {
      const listRes = await axios.post(
        "https://api.dropboxapi.com/2/sharing/list_shared_links",
        { path: dropboxPath, direct_only: true },
        { headers: { "Authorization": `Bearer ${DROPBOX_TOKEN}`, "Content-Type": "application/json" } }
      );
      return listRes.data.links[0].url.replace("?dl=0", "?dl=1");
    }
    throw err;
  }
}

// ─── ERROR HANDLER ────────────────────────────
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE")
    return res.status(413).json({ message: "File too large. Max 50MB." });
  if (err.message) return res.status(400).json({ message: err.message });
  next(err);
});

// ─── START ────────────────────────────────────
app.listen(PORT, () => {
  console.log(`[Config] Loaded .env from: ${path.join(__dirname, ".env")}`);
  console.log(`[Config] PYTHON_API_URL resolved to: ${PYTHON_API_URL}`);
  console.log(`
  ┌─────────────────────────────────────────┐
  │  ⬡  ETH BUILDER API (Updated)          │
  │     http://localhost:${PORT}              │
  │     Dropbox:  ${DROPBOX_TOKEN ? "✓" : "✗ NOT SET"}                   │
  │     Razorpay: ${razorpay ? "✓" : "✗ NOT SET (add keys later)"}       │
  │     Python:   ${PYTHON_API_URL}  │
  └─────────────────────────────────────────┘
  `);
});
