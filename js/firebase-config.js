// Hall Food Token Management System — Firebase config
// Project: HallBite (projectId: hallbite)
// This is the public web-app config for the HallBite Firebase project.
// It is NOT a password or a service-account secret — web apps ship with
// this config in their code. Data security comes from Firebase
// Authentication + firestore.rules, NOT from hiding this config.
// NEVER put a service-account key or SSLCOMMERZ store password in this file.

window.HFT_USE_FIREBASE = true;

window.HFT_FIREBASE_CONFIG = {
  apiKey: "AIzaSyAojE-4-UA7KA-J8iDHwzS_p3ADrw2ghiI",
  authDomain: "hallbite.firebaseapp.com",
  projectId: "hallbite",
  storageBucket: "hallbite.firebasestorage.app",
  messagingSenderId: "1047984471410",
  appId: "1:1047984471410:web:824473fb5d45c8b77a71eb",
  measurementId: "G-HLM3CZE5MJ"
};

// Firestore collections used by js/app.js:
// users/{uid}      { name, studentId, hall, email, role: "student"|"admin", createdAt }
//                    NOTE: {uid} is the Firebase Auth UID — the document ID MUST
//                    equal the Auth UID, or firestore.rules isAdmin() will not match.
// tokens/{tokenId} { tokenId, ownerUid, studentId, studentName, hall,
//                    mealType: "lunch"|"dinner", price, date,
//                    status: "unused"|"used"|"pending", paymentMethod,
//                    paymentStatus, createdAt, usedAt }
// halls/{code}     { name, lunchPrice, dinnerPrice, active }
// payments/{id}    { ownerUid, studentId, tokenId, amount, method, status, gatewayRef, createdAt }
