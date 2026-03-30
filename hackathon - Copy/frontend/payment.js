/**
 * ══════════════════════════════════════════════
 * payment.js — ETH BUILDER
 * Handles Razorpay payment flow for 3D model download
 *
 * Flow:
 * 1. User clicks "Download" on a converted 3D model
 * 2. Frontend calls POST /create-order (backend)
 * 3. Backend creates Razorpay order, returns order ID
 * 4. Razorpay modal opens
 * 5. On success → backend verifies signature
 * 6. Download unlocked
 * ══════════════════════════════════════════════
 *
 * 🔧 SETUP: Add Razorpay script to index.html:
 * <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
 */

// ─── CONFIG ───────────────────────────────────
// TODO: Replace with your Razorpay Key ID (safe to expose — it's public)
const RAZORPAY_KEY_ID = "rzp_test_YOUR_KEY_ID_HERE";

// Price per download (in paise — 1 INR = 100 paise)
// 49900 paise = ₹499
const DOWNLOAD_PRICE_PAISE = 49900;
const DOWNLOAD_PRICE_LABEL = "₹499";

// ══════════════════════════════════════════════
// MAIN: Initiate payment for 3D model download
// ══════════════════════════════════════════════

/**
 * Opens Razorpay payment modal.
 * On success, triggers the download of the 3D model file.
 *
 * @param {Object} options
 * @param {string} options.objFileName  - e.g. "abc123.obj"
 * @param {string} options.originalName - original blueprint filename
 * @param {string} options.userId       - Firebase UID
 * @param {string} options.userEmail    - user's email
 * @param {string} options.userName     - user's display name
 */
async function initiateDownloadPayment({ objFileName, originalName, userId, userEmail, userName }) {

  showToast(`Preparing secure checkout for ${DOWNLOAD_PRICE_LABEL}…`, "info");

  try {
    // Step 1: Create order on backend
    const orderData = await createRazorpayOrder({ objFileName, userId, originalName });

    // Step 2: Open Razorpay modal
    openRazorpayModal({
      orderId:      orderData.orderId,
      amount:       orderData.amount,
      objFileName,
      originalName,
      userId,
      userEmail,
      userName
    });

  } catch (err) {
    console.error("[Payment] Error:", err);
    showToast("Payment setup failed. Please try again.", "error");
  }
}

// ══════════════════════════════════════════════
// STEP 1: Create order via backend
// ══════════════════════════════════════════════

async function createRazorpayOrder({ objFileName, userId, originalName }) {
  const token = await currentUser.getIdToken();

  const response = await fetch(`${API_BASE_URL}/create-order`, {
    method: "POST",
    headers: {
      "Content-Type":  "application/json",
      "Authorization": `Bearer ${token}`
    },
    body: JSON.stringify({
      objFileName,
      userId,
      originalName,
      amount: DOWNLOAD_PRICE_PAISE
    })
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.message || "Could not create order");
  }

  return response.json(); // { orderId, amount, currency }
}

// ══════════════════════════════════════════════
// STEP 2: Open Razorpay modal
// ══════════════════════════════════════════════

function openRazorpayModal({ orderId, amount, objFileName, originalName, userId, userEmail, userName }) {

  const options = {
    key:         RAZORPAY_KEY_ID,
    amount:      amount,          // in paise
    currency:    "INR",
    name:        "ETH BUILDER",
    description: `3D Blueprint Download — ${originalName}`,
    image:       "",              // optional logo URL
    order_id:    orderId,

    // Prefill user details
    prefill: {
      name:  userName  || "",
      email: userEmail || ""
    },

    // Theme matches ETH BUILDER gold
    theme: {
      color: "#c8a97e"
    },

    // ── ON PAYMENT SUCCESS ──
    handler: async function (response) {
      console.log("[Razorpay] Payment success:", response);
      showToast("Payment successful! Preparing download…", "success");

      try {
        // Verify payment signature on backend
        await verifyPayment({
          razorpay_order_id:   response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature:  response.razorpay_signature,
          objFileName,
          userId
        });

        // Trigger download
        await downloadObjFile(objFileName, originalName);

      } catch (err) {
        console.error("[Payment] Verification failed:", err);
        showToast("Payment verification failed. Contact support.", "error");
      }
    },

    // ── ON MODAL CLOSE / DISMISS ──
    modal: {
      ondismiss: function () {
        showToast("Payment cancelled.", "info");
      }
    }
  };

  // Check Razorpay script is loaded
  if (typeof Razorpay === "undefined") {
    showToast("Payment system not loaded. Please refresh.", "error");
    return;
  }

  const rzp = new Razorpay(options);

  // Handle payment failure (card declined, etc.)
  rzp.on("payment.failed", function (response) {
    console.error("[Razorpay] Payment failed:", response.error);
    showToast(`Payment failed: ${response.error.description}`, "error");
  });

  rzp.open();
}

// ══════════════════════════════════════════════
// STEP 3: Verify payment on backend
// ══════════════════════════════════════════════

async function verifyPayment({ razorpay_order_id, razorpay_payment_id, razorpay_signature, objFileName, userId }) {
  const token = await currentUser.getIdToken();

  const response = await fetch(`${API_BASE_URL}/verify-payment`, {
    method: "POST",
    headers: {
      "Content-Type":  "application/json",
      "Authorization": `Bearer ${token}`
    },
    body: JSON.stringify({
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      objFileName,
      userId
    })
  });

  if (!response.ok) {
    throw new Error("Payment verification failed");
  }

  // Save payment record to Firestore
  const data = await response.json();
  await savePaymentRecord(userId, {
    orderId:    razorpay_order_id,
    paymentId:  razorpay_payment_id,
    objFileName,
    amount:     DOWNLOAD_PRICE_PAISE,
    status:     "success"
  });

  return data;
}

// ══════════════════════════════════════════════
// STEP 4: Trigger file download
// ══════════════════════════════════════════════

async function downloadObjFile(objFileName, originalName) {
  showToast("Download starting…", "success");

  try {
    const token = await currentUser.getIdToken();

    // Request download from backend (backend serves the file)
    const response = await fetch(`${API_BASE_URL}/download-model/${objFileName}`, {
      headers: { "Authorization": `Bearer ${token}` }
    });

    if (!response.ok) throw new Error("Download failed");

    // Convert response to blob and trigger browser download
    const blob = await response.blob();
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href     = url;
    a.download = originalName.replace(/\.[^/.]+$/, "") + "_3d.obj";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast("3D model downloaded successfully! 🎉", "success");

  } catch (err) {
    console.error("[Download] Error:", err);
    showToast("Download failed. Please try again.", "error");
  }
}

// ══════════════════════════════════════════════
// FIRESTORE: Save payment record
// ══════════════════════════════════════════════

async function savePaymentRecord(userId, paymentData) {
  try {
    await db
      .collection("users")
      .doc(userId)
      .collection("payments")
      .add({
        ...paymentData,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    console.log("[Firestore] Payment record saved");
  } catch (err) {
    console.error("[Firestore] Payment save error:", err);
  }
}

/**
 * 🔧 ADD TO .env:
 * RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxx
 * RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxxxxxxxxx
 *
 * 🔧 ADD TO index.html <head>:
 * <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
 *
 * 🔧 ADD TO index.html before closing </body>:
 * <script src="payment.js"></script>
 */