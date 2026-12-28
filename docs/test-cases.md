# CinemaHub test cases

Manual and automated test cases for login, seat selection/locking, checkout, profile and security.
"Automated" means covered by `CinemaHub/server/app.test.ts` (`bun test`).

| ID | Area | Steps | Expected result | Type |
|----|------|-------|-----------------|------|
| AUTH-01 | Register | Register with valid username, email, password | Account created, signed in, redirected to Movies | Manual |
| AUTH-02 | Register duplicate | Register again with the same username or email | Error shown, HTTP 409 JSON, no second account | Automated |
| AUTH-03 | Login success | Log in with correct username/email and password | Signed in, redirected | Manual |
| AUTH-04 | Login wrong password | Log in with correct username but wrong password | Error shown, HTTP 401 JSON `{error:'BAD_CREDENTIALS'}` | Automated |
| AUTH-05 | Login unknown user | Log in with a username that does not exist | Same generic error as AUTH-04 (no account enumeration) | Manual |
| AUTH-06 | Session expiry | Wait 15 minutes, then perform an action / connect socket | Access token refreshed automatically; or user is asked to sign in again | Manual |
| AUTH-07 | Logout | Click Logout, then call `/auth/refresh` with the old refresh token | Refresh token rejected, local tokens cleared | Manual |
| AUTH-08 | Google sign-in | Click "Sign in with Google" and pick an account | Server verifies ID token, user created/found by `sub`, signed in | Manual |
| AUTH-09 | Google forged credential | POST `/auth/google` with `{credential:'not-a-google-token'}` | HTTP 401 JSON `INVALID_GOOGLE_TOKEN` | Automated |
| AUTH-10 | Google spoofed profile | POST `/auth/google` with `{email:'admin@gmail.com', googleId:'123', ...}` | HTTP 400 `INVALID_INPUT`; no account created or linked | Automated |
| AUTH-11 | Google email collision | Google login with email matching an existing password account | HTTP 409 `EMAIL_IN_USE`; password account not linked or taken over | Manual |
| AUTH-12 | Missing secrets | Start server without `ACCESS_TOKEN_SECRET` or `REFRESH_TOKEN_SECRET` | Startup fails with error | Automated |
| AUTH-13 | Old default secret | Call `/auth/profile` with a token signed using `access-secret-example` | HTTP 401 `INVALID_TOKEN` | Automated |
| AUTH-14 | Public user file | GET `/users-data.json` | HTTP 404 JSON, no user or password data | Automated |
| SEAT-01 | Seat map loads | Open seat selection for a future showtime while signed in | Showtimes, movie title and seat grid load; Live badge appears | Manual |
| SEAT-02 | Select seat | Click an available seat | Server confirms lock; seat turns selected and appears in Selected Seats | Manual |
| SEAT-03 | Two users same seat | Two signed-in users open the same showtime; both click seat A1 at the same time | Exactly one gets the seat; the other sees "just selected by another user" | Manual |
| SEAT-04 | Live update to others | User 1 selects A1 | User 2 sees A1 turn locked (orange) within a second or two | Manual |
| SEAT-05 | Deselect via seat chip | Select A1, then click the x on the A1 chip | A1 is unlocked on the server and becomes available for User 2 | Manual |
| SEAT-06 | Deselect via seat click | Select A1, then click A1 again | A1 unlocked and removed from selection | Manual |
| SEAT-07 | Max seats | Try to select more than 10 seats | 11th seat rejected with message | Manual |
| SEAT-08 | Clear selection | Select several seats, click Clear Selection | All seats unlocked for others; ticket counts reset | Manual |
| SEAT-09 | Lock expiry | User 1 selects A1 and waits 3 minutes without checkout | A1 is unlocked automatically and disappears from User 2's locked view | Manual |
| SEAT-10 | Leave page | User 1 selects A1 then navigates away | A1 is unlocked on disconnect/leave | Manual |
| SEAT-11 | Unauthenticated socket | Connect Socket.IO without a token and emit `lock-seat` | Connection rejected with `Unauthorized`; seat not locked | Automated |
| SEAT-12 | Forged-token socket | Connect Socket.IO with an invalid token | Connection rejected with `Unauthorized` | Automated |
| SEAT-13 | Two authenticated sockets | Two valid tokens try to lock seat A-1 on one showtime | First gets `lock-success`, second gets `lock-failed` | Automated |
| SEAT-14 | Past showtime | Open a movie whose only showtimes are in the past, or emit `lock-seat` for one | Showtime hidden in UI; server rejects lock with error | Manual |
| SEAT-15 | Reconnect | Disconnect/reconnect network while on seat page | Socket reconnects and rejoins showtime; locked seats reloaded | Manual |
| BOOK-01 | Ticket price and fee | Select 2 adult tickets at $18.50 | Seat summary, Checkout and Profile show subtotal $37.00, fee $2.50, total $39.50 | Manual |
| BOOK-02 | Checkout is demo | Open Checkout | No card number/CVV fields; demo notice shown; button confirms without payment details | Manual |
| BOOK-03 | Confirm booking | Confirm on Checkout | Booking created, code shown, seats marked occupied, cart cleared | Manual |
| BOOK-04 | Ticket type mismatch | Select 2 seats but only 1 ticket | Proceed to Checkout disabled | Manual |
| PROF-01 | Bookings list | Open Profile after a booking | Booking appears with total including fee; can cancel if >= 2 hours before showtime | Manual |
| PROF-02 | Cancel booking | Cancel an upcoming booking | Status becomes cancelled; removed from upcoming list | Manual |
| PROF-03 | Review edit flow | Profile -> Reviews -> Edit on own review | MovieDetail opens review modal prefilled; also works after page refresh | Manual |
| PROF-04 | Edit another user's review by URL | Visit `/movies/:id?editReview=<other-id>` | Modal does not open; query removed | Manual |
| REV-01 | Ratings | Open a movie with 9.3 score and user reviews | Header shows 9.3/10; reviews section shows average out of 5 stars; average updates immediately after submit/edit/delete | Manual |
| UI-01 | Base path images | Build with `VITE_BASE_PATH` set and serve under that subpath | Home images, favicon, router links and JSON data load under subpath | Manual |
| UI-02 | Production build | `bun run build` | Build succeeds with no errors | Automated (CI) |
