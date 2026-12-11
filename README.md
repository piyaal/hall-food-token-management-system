# Hall Food Token Management System

A web-based hall meal token system for university residential halls
(BSMRH, JAMH, SJRH, AKBH, SJJIH). Default meal prices are Lunch ৳50 and
Dinner ৳60, editable by an admin for each hall.

## Stack

- Plain **HTML, CSS and JavaScript** (no frontend framework)
- **Firebase Authentication** for student and admin sign-in
- **Cloud Firestore** for users, tokens, halls, payments, notices and messages
- **Firebase Hosting** configuration included (`firebase.json`)
- QR code generation for token verification

The Firebase web configuration in `js/firebase-config.js` is public web-app
configuration, not a password or service-account secret. Access is protected
by Firebase Authentication and `firestore.rules`. Never add a service-account
key or payment-gateway secret to this repository.

## Features

- Student registration and login
- Buy one Lunch and/or Dinner token per date
- My Tokens with QR code and unique token ID
- Admin dashboard with students, sales by hall and revenue reports
- Manual-payment approval and rejection
- Admin-only token verification and one-time redemption
- Sales dashboard (`dashboard.html`)
- Notice Board shared with the HallBite Flutter app
- Student-to-admin messaging with a shared admin inbox
- About Us and Contact Us pages

Online payment is currently **simulated** and labelled as such in the UI.
Manual payment is confirmed by an admin before a token becomes redeemable.

## Run locally

Serve the folder with a static server:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000`. An internet connection is required because
authentication and data use Firebase.

## Firebase setup

1. Create or select a Firebase project.
2. Enable **Authentication → Email/Password**.
3. Create **Cloud Firestore** and publish `firestore.rules`.
4. Put the project's web configuration in `js/firebase-config.js`.
5. Register the first user, then change that user's Firestore
   `users/{uid}` document `role` field to `admin`.
6. Log in through Admin Login; the five halls are seeded automatically.

Registration always creates a `student`. Admin access is granted only by
changing the user's role in Firestore.

## Photo asset

The About Us page expects `assets/piyal.jpg`. Add that image file to the
`assets` folder before deploying if it is not present in your checkout.

## Screenshots

See the [screenshots gallery](screenshots/README.md).

## Related project

The companion Flutter app is **HallBite**, using the same Firebase backend so
website and app data stay in sync.
