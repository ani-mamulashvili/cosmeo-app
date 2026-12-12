// Georgian versions of the messages the server (worker/) sends back.
//
// The server answers in English. In Georgian mode, src/lib/api.js swaps a
// known message for its translation before it reaches a toast or a form.
// Unknown messages are shown unchanged, so a missing entry never hides an
// error. Machine codes such as "waitlist_pending" are handled by the pages
// themselves and are intentionally not listed here.
//
// When you add or change a server message, add its Georgian version here.

const EXACT = {
  // Sign-in, accounts
  "Invalid email or password": "ელ-ფოსტა ან პაროლი არასწორია",
  "Email and password are required": "შეიყვანე ელ-ფოსტა და პაროლი",
  "Email required": "შეიყვანე ელ-ფოსტა",
  "Please enter a valid email address.": "შეიყვანე სწორი ელ-ფოსტის მისამართი.",
  "Please use a permanent email address.": "გამოიყენე მუდმივი ელ-ფოსტის მისამართი.",
  "Please confirm you're not a robot and try again.": "დაადასტურე, რომ რობოტი არ ხარ, და სცადე თავიდან.",
  "The security check is temporarily unavailable. Please try again in a minute.": "უსაფრთხოების შემოწმება დროებით მიუწვდომელია. სცადე ერთ წუთში.",
  "Username, email and password are required": "შეიყვანე მომხმარებლის სახელი, ელ-ფოსტა და პაროლი",
  "Username must be at least 2 characters": "მომხმარებლის სახელი უნდა იყოს მინიმუმ 2 სიმბოლო",
  "Username must be 15 characters or fewer": "მომხმარებლის სახელი უნდა იყოს მაქსიმუმ 15 სიმბოლო",
  "Username may only contain English letters, numbers, underscores, and dots": "მომხმარებლის სახელში დასაშვებია მხოლოდ ინგლისური ასოები, ციფრები, ქვედა ტირე და წერტილი",
  "That username is already taken": "ეს მომხმარებლის სახელი უკვე დაკავებულია",
  "Password must be at least 6 characters": "პაროლი უნდა იყოს მინიმუმ 6 სიმბოლო",
  "Password is too long": "პაროლი ძალიან გრძელია",
  "Token and password required": "ბმული ან პაროლი აკლია",
  "Token required": "ბმული აკლია",
  "Invalid or expired reset link": "პაროლის აღდგენის ბმული არასწორია ან ვადა გაუვიდა",
  "Invalid or expired verification link": "დადასტურების ბმული არასწორია ან ვადა გაუვიდა",
  "Invalid or expired token": "სესიას ვადა გაუვიდა. შედი თავიდან.",
  "Email already verified": "ელ-ფოსტა უკვე დადასტურებულია",
  "This account has been suspended.": "ეს ანგარიში შეჩერებულია.",
  "This account has already been deleted.": "ეს ანგარიში უკვე წაშლილია.",
  "Type DELETE to confirm account deletion.": "ანგარიშის წასაშლელად ჩაწერე DELETE.",
  "This is an admin account. Type its email address to confirm deletion.": "ეს ადმინისტრატორის ანგარიშია. წასაშლელად ჩაწერე მისი ელ-ფოსტა.",
  "No fields to update": "შესაცვლელი არაფერია",
  "Invalid profile value": "პროფილის მონაცემი არასწორია",
  "Bio must be 200 characters or fewer": "ბიო მაქსიმუმ 200 სიმბოლო უნდა იყოს",
  "Avatar upload failed": "პროფილის ფოტოს ატვირთვა ვერ მოხერხდა",
  "Cover upload failed": "ფონის ფოტოს ატვირთვა ვერ მოხერხდა",
  "This picture can't be used on Cosmeo. If you think this is a mistake, write to hello@cosmeo.shop.": "ამ სურათის გამოყენება Cosmeo-ზე არ შეიძლება. თუ ფიქრობ, რომ ეს შეცდომაა, მოგვწერე hello@cosmeo.shop-ზე.",
  "User not found": "მომხმარებელი ვერ მოიძებნა",
  "Unauthorized": "საჭიროა ანგარიშზე შესვლა",
  "Forbidden": "წვდომა აკრძალულია",
  "Not authorized": "წვდომა აკრძალულია",
  // Email
  "Email sending is not configured yet (RESEND_API_KEY). Nothing was sent or changed.": "ელ-ფოსტის გაგზავნა ჯერ არ არის გამართული. არაფერი გაგზავნილა და არაფერი შეცვლილა.",
  "The email could not be sent. Nothing was changed.": "ელ-ფოსტა ვერ გაიგზავნა. არაფერი შეცვლილა.",
  // Rate limits
  "Too many login attempts. Please try again in 15 minutes.": "შესვლის ძალიან ბევრი მცდელობა. სცადე 15 წუთში.",
  "Too many accounts created from this IP. Please try again later.": "ამ ქსელიდან ძალიან ბევრი ანგარიში შეიქმნა. სცადე მოგვიანებით.",
  "Too many sign-ups from this network. Please try again later.": "ამ ქსელიდან ძალიან ბევრი რეგისტრაციაა. სცადე მოგვიანებით.",
  "Too many password reset requests. Please try again later.": "პაროლის აღდგენის ძალიან ბევრი მოთხოვნა. სცადე მოგვიანებით.",
  "Too many account deletion attempts. Please try again later.": "ანგარიშის წაშლის ძალიან ბევრი მცდელობა. სცადე მოგვიანებით.",
  "Too many uploads. Please try again later.": "ძალიან ბევრი ატვირთვა. სცადე მოგვიანებით.",
  "Too many verification emails. Please try again in an hour.": "დადასტურების წერილი ბევრჯერ გაიგზავნა. სცადე ერთ საათში.",
  "Too many reports. Please try again later.": "ძალიან ბევრი რეპორტი. სცადე მოგვიანებით.",
  "Too many reviews. Please try again later.": "ძალიან ბევრი შეფასება. სცადე მოგვიანებით.",
  "You are sending messages too quickly. Please try again later.": "შეტყობინებებს ძალიან სწრაფად აგზავნი. სცადე ცოტა ხანში.",
  // Listings
  "Listing not found": "განცხადება ვერ მოიძებნა",
  "Member not found": "წევრი ვერ მოიძებნა",
  "You can't follow this member.": "ამ წევრის გამოწერა შეუძლებელია.",
  "You can't follow yourself.": "საკუთარი თავის გამოწერა შეუძლებელია.",
  "Invalid body": "მოთხოვნა არასწორია",
  "Invalid signature": "ხელმოწერა არასწორია",
  "This listing doesn't need paying for.": "ამ განცხადებაზე გადახდა საჭირო არ არის.",
  "Only a live listing can be boosted.": "აწევა მხოლოდ აქტიურ განცხადებას შეიძლება.",
  "Invalid payment request": "გადახდის მოთხოვნა არასწორია",
  "Too many attempts. Please try again later.": "ძალიან ბევრი მცდელობა. სცადე მოგვიანებით.",
  "The payment service isn't answering. Please try again in a moment.": "გადახდის სერვისი არ პასუხობს. სცადე ცოტა ხანში.",
  "Payments are not available yet.": "გადახდები ჯერ ხელმისაწვდომი არ არის.",
  "Invalid listing id": "განცხადება ვერ მოიძებნა",
  "Not found or not authorized": "ვერ მოიძებნა ან წვდომა არ გაქვს",
  "Please enter a descriptive title for your listing.": "ჩაწერე განცხადების გასაგები სათაური.",
  "Description must be at least 10 characters": "აღწერა უნდა იყოს მინიმუმ 10 სიმბოლო",
  "Description must be 5000 characters or fewer": "აღწერა უნდა იყოს მაქსიმუმ 5000 სიმბოლო",
  "Brand must be 255 characters or fewer": "ბრენდი უნდა იყოს მაქსიმუმ 255 სიმბოლო",
  "Fandom must be 100 characters or fewer": "ფენდომი უნდა იყოს მაქსიმუმ 100 სიმბოლო",
  "Location must be 150 characters or fewer": "მდებარეობა უნდა იყოს მაქსიმუმ 150 სიმბოლო",
  "Select a valid category": "აირჩიე კატეგორია",
  "At least one image is required": "საჭიროა მინიმუმ ერთი ფოტო",
  "Must be listed for sale or for rent (or both)": "აირჩიე: იყიდება, ქირავდება ან ორივე",
  "Sale price required when listing for sale": "მიუთითე გასაყიდი ფასი",
  "Daily rental price required when listing for rent": "მიუთითე ქირის დღიური ფასი",
  "Prices can have at most 2 decimal places": "ფასს წერტილის შემდეგ მაქსიმუმ 2 ციფრი შეიძლება ჰქონდეს",
  "Refundable security deposit is required for rental listings": "ქირავდებისას საჭიროა დასაბრუნებელი დეპოზიტი",
  "Rental duration is required for rental listings": "მიუთითე ქირის ვადა",
  "Please specify the custom rental duration": "მიუთითე ქირის ვადა",
  "Please choose how the buyer gets the item: pickup, shipping, or both.": "აირჩიე, როგორ მიიღებს მყიდველი ნივთს: თვითგატანა, მიწოდება ან ორივე.",
  "Invalid filter": "ფილტრი არასწორია",
  // Events
  "Event not found": "ივენთი ვერ მოიძებნა",
  "This event has already ended.": "ეს ივენთი უკვე დასრულდა.",
  "Name must be at least 2 characters": "სახელი უნდა იყოს მინიმუმ 2 სიმბოლო",
  "Name must be 100 characters or fewer": "სახელი უნდა იყოს მაქსიმუმ 100 სიმბოლო",
  "Add a place": "მიუთითე ადგილი",
  "Place must be 150 characters or fewer": "ადგილი უნდა იყოს მაქსიმუმ 150 სიმბოლო",
  "Description must be 1000 characters or fewer": "აღწერა უნდა იყოს მაქსიმუმ 1000 სიმბოლო",
  "The end date can't be before the start date": "დასრულების თარიღი დაწყებამდე ვერ იქნება",
  "Choose a date": "აირჩიე თარიღი",
  // Photos
  "Upload failed": "ატვირთვა ვერ მოხერხდა",
  "No file uploaded": "ფაილი არ აიტვირთა",
  "No files uploaded": "ფაილები არ აიტვირთა",
  "File too large": "ფაილი ძალიან დიდია",
  "Image not found": "ფოტო ვერ მოიძებნა",
  "Invalid image URL": "ფოტოს ბმული არასწორია",
  "Unsupported image format. Please upload a JPG, PNG, WEBP, or GIF.": "ეს ფორმატი არ მუშაობს. ატვირთე JPG, PNG, WEBP ან GIF ფოტო.",
  "Unsupported image. Please choose a JPG, PNG, WEBP, AVIF or GIF photo and try again.": "ეს ფოტო არ მუშაობს. აირჩიე JPG, PNG, WEBP, AVIF ან GIF ფოტო და სცადე თავიდან.",
  "Image is too large after resizing. Please try a different photo.": "ფოტო ძალიან დიდია. სცადე სხვა ფოტო.",
  "Image dimensions are too large. Please refresh the page and try again.": "ფოტოს ზომა ძალიან დიდია. განაახლე გვერდი და სცადე თავიდან.",
  "Each image needs its thumbnail. Please refresh the page and try again.": "ფოტოს ატვირთვა ვერ მოხერხდა. განაახლე გვერდი და სცადე თავიდან.",
  "The photo could not be found. Please upload it again.": "ფოტო ვერ მოიძებნა. ატვირთე თავიდან.",
  "This photo was already sent. Please upload it again.": "ეს ფოტო უკვე გაგზავნილია. ატვირთე თავიდან.",
  // Listing photos (Sell → Publish)
  "The same photo was added twice.": "ერთი და იგივე ფოტო ორჯერ არის დამატებული.",
  "Please upload at least one photo before publishing.": "გამოქვეყნებამდე ატვირთე მინიმუმ ერთი ფოტო.",
  "One of the photos could not be found. Please upload it again.": "ერთ-ერთი ფოტო ვერ მოიძებნა. ატვირთე თავიდან.",
  "One of the photos is already used by another listing. Please upload it again.": "ერთ-ერთი ფოტო უკვე გამოყენებულია სხვა განცხადებაში. ატვირთე თავიდან.",
  "This listing is being checked by our moderators and can't be changed right now.": "ამ განცხადებას ახლა მოდერატორები ამოწმებენ და მისი შეცვლა ამჟამად შეუძლებელია.",
  "Storage is temporarily unavailable. Please try again.": "საცავი დროებით მიუწვდომელია. სცადე თავიდან.",
  // Chat
  "A message needs text or an image": "დაწერე ტექსტი ან დაამატე ფოტო",
  "Invalid message": "შეტყობინება არასწორია",
  "Cannot message yourself": "საკუთარ თავს ვერ მისწერ",
  "Conversation not found": "მიმოწერა ვერ მოიძებნა",
  "This user is no longer available.": "ეს მომხმარებელი აღარ არის ხელმისაწვდომი.",
  "This item is no longer available.": "ეს ნივთი აღარ არის ხელმისაწვდომი.",
  "You blocked this member. Unblock them to send messages.": "ეს მომხმარებელი დაბლოკილი გყავს. შეტყობინების გასაგზავნად განბლოკე.",
  "You can't message this member.": "ამ მომხმარებელს ვერ მისწერ.",
  "You can't block yourself.": "საკუთარ თავს ვერ დაბლოკავ.",
  // Reviews, reports, notifications
  "Cannot review yourself": "საკუთარ თავს ვერ შეაფასებ",
  "You can only review people you dealt with on this listing.": "შეფასება შეგიძლია მხოლოდ იმ ადამიანის, ვისთანაც ამ ნივთზე გქონდა საქმე.",
  "Invalid comment": "კომენტარი არასწორია",
  "rating must be a whole number from 1 to 5": "შეფასება უნდა იყოს 1-დან 5-მდე",
  "review_type must be 'seller' or 'buyer'": "შეფასების ტიპი არასწორია",
  "listing_id required": "განცხადება არ არის მითითებული",
  "seller_id required": "გამყიდველი არ არის მითითებული",
  "buyer_id required": "მყიდველი არ არის მითითებული",
  "Cannot report yourself": "საკუთარ თავს ვერ დაარეპორტებ",
  "Cannot report your own listing": "საკუთარ განცხადებას ვერ დაარეპორტებ",
  "Must supply reported_user_id or listing_id": "აირჩიე მომხმარებელი ან განცხადება",
  "The reported user is not part of this conversation": "ეს მომხმარებელი ამ მიმოწერის მონაწილე არ არის",
  "You already have an open report for this target": "ამაზე უკვე გაქვს გაგზავნილი რეპორტი",
  "Report not found": "რეპორტი ვერ მოიძებნა",
  "Notification not found": "შეტყობინება ვერ მოიძებნა",
  // Admin
  "Admin accounts can't be moderated from the dashboard.": "ადმინისტრატორის ანგარიშის მართვა პანელიდან შეუძლებელია.",
  "Invalid status": "სტატუსი არასწორია",
  "Status must be resolved or ignored": "სტატუსი უნდა იყოს „მოგვარებულია“ ან „იგნორირებულია“",
  "Resolution note must be text of at most 1000 characters": "შენიშვნა უნდა იყოს მაქსიმუმ 1000 სიმბოლო",
  "Too many emails requested. Please wait a while and try again.": "ძალიან ბევრი წერილი მოითხოვე. ცოტა ხანს მოიცადე და სცადე თავიდან.",
  "This report has no conversation attached.": "ამ რეპორტს საუბარი არ ახლავს.",
  "Invalid message id": "არასწორი მოთხოვნა",
  "Password must be at least 8 characters": "პაროლი უნდა იყოს მინიმუმ 8 სიმბოლო",
  "That invite code doesn't exist or is inactive.": "ეს მოწვევის კოდი არ არსებობს ან აღარ მოქმედებს.",
  "Enter your current password and a new one.": "შეიყვანე ახლანდელი და ახალი პაროლი.",
  "Your current password is not right.": "ახლანდელი პაროლი არასწორია.",
  "The new password must be different from the current one.": "ახალი პაროლი ახლანდელისგან განსხვავებული უნდა იყოს.",
  "That username is reserved. Please choose another one.": "ეს სახელი დაკავებულია Cosmeo-სთვის. აირჩიე სხვა.",
  "Number of sign-ups must be a whole number from 1 to 10000 (or empty for no limit).": "რეგისტრაციების რაოდენობა უნდა იყოს მთელი რიცხვი 1-დან 10000-მდე (ან ცარიელი — შეუზღუდავი).",
  "Days must be a whole number from 1 to 365 (or empty for no end).": "დღეები უნდა იყოს მთელი რიცხვი 1-დან 365-მდე (ან ცარიელი — ვადის გარეშე).",
  "Days must be a whole number from 1 to 365.": "დღეები უნდა იყოს მთელი რიცხვი 1-დან 365-მდე.",
  // Generic
  "Not found": "ვერ მოიძებნა",
  "Invalid id": "არასწორი მოთხოვნა",
  "Invalid user id": "მომხმარებელი ვერ მოიძებნა",
  "Invalid path": "არასწორი მისამართი",
  "Server is not configured correctly.": "სერვერი სწორად არ არის გამართული.",
  "Internal error": "დროებითი შეცდომა. სცადე თავიდან.",
};

// Machine codes the pages do not handle themselves: readable text in BOTH
// languages. (Codes the pages check, e.g. "listing_limit_reached", are left alone.)
const CODES = {
  account_deleted: ["This account has been deleted.", "ეს ანგარიში წაშლილია."],
  account_suspended: ["This account has been suspended.", "ეს ანგარიში შეჩერებულია."],
  email_not_verified: ["Please verify your email address first.", "ჯერ დაადასტურე ელ-ფოსტა."],
  waitlist_pending: ["You're on the waitlist. Full access opens with an invite.", "მოლოდინის სიაში ხარ. სრული წვდომა მოწვევით გაიხსნება."],
};

// Messages that contain a number.
const PATTERNS = [
  [/^Admin passwords must be at least (\d+) characters\.$/, (n) => `ადმინისტრატორის პაროლი უნდა იყოს მინიმუმ ${n} სიმბოლო.`],
  [/^Comment is too long \(maximum (\d+) characters\)\.$/, (n) => `კომენტარი ძალიან გრძელია (მაქსიმუმ ${n} სიმბოლო).`],
  [/^Message is too long \(maximum (\d+) characters\)\.$/, (n) => `შეტყობინება ძალიან გრძელია (მაქსიმუმ ${n} სიმბოლო).`],
  [/^Too many images\. Maximum (\d+) per listing\.$/, (n) => `ძალიან ბევრი ფოტო. მაქსიმუმ ${n} ერთ განცხადებაზე.`],
  [/^Bio must be (\d+) characters or fewer$/, (n) => `ბიო უნდა იყოს მაქსიმუმ ${n} სიმბოლო`],
];

// Returns the Georgian version of a server message, or the message unchanged.
export function translateServerMessage(message, language) {
  if (typeof message !== "string") return message;
  if (CODES[message]) return CODES[message][language === "ka" ? 1 : 0];
  if (language !== "ka") return message;
  if (EXACT[message]) return EXACT[message];
  for (const [re, fn] of PATTERNS) {
    const m = message.match(re);
    if (m) return fn(m[1]);
  }
  return message;
}
