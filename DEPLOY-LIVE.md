# Go Live — Firebase Hosting (HallBite)

Goal: a public link like https://hallbite.web.app that anyone can open.
Everything below runs on YOUR computer, inside the `hall-food-token` folder.
The project files are already prepared (`firebase.json` + `.firebaserc` are
included, pointing at the HallBite project) — you do NOT need `firebase init`.

## One-time setup

1. Install Node.js (LTS) from https://nodejs.org — needed for the Firebase CLI.
   Check it worked: open a terminal and run `node -v` (should print a version).
2. Install the Firebase CLI:
   - Windows: `npm install -g firebase-tools`
   - Mac/Linux: same command (use `sudo` only if it asks).
3. Log in with the Google account that owns HallBite:
   - `firebase login`
   - A browser tab opens — sign in and allow access.

## Deploy (every time you want to publish / update the live site)

1. Open a terminal inside the `hall-food-token` folder.
2. Run: `firebase deploy --only hosting`
3. When it finishes it prints your live URL:
   - https://hallbite.web.app
   - https://hallbite.firebaseapp.com (same site)
4. Share that link with anyone. Students can register and log in right away —
   these domains are automatically allowed in Firebase Authentication.
   (`localhost` also stays allowed for your local testing.)

## After changing any file later

Edit the file → run `firebase deploy --only hosting` again → the live site
updates within a minute. Your data (students, tokens) is in Firestore and is
NOT touched by hosting deploys.

## Notes

- Cost: free on the Spark plan for normal hall use.
- `firestore.rules`, README and guide files are excluded from the public site
  by the `ignore` list in `firebase.json`.
- If deploy says "Error: Failed to get Firebase project hallbite", run
  `firebase login` again and make sure you picked the HallBite owner account.
- Rollback: Firebase Console → Hosting → Release history lets you roll back
  to any previous version in one click.
