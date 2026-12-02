# Admin console glossary (O'zbekcha)

The admin console (`/ops`, admin.mastersat.uz) is in Uzbek only. The owner asked for this on 2026-12-02:
"to'liq admin panelni o'zbek tiliga qaytaring, ingliz tili kerak emas".

- Strings are written in place, in Uzbek. There are no keys and no dictionary. English is removed, not kept beside it.
- The builder (questions.mastersat.uz) is out of scope and stays in English. Its shared shell words come from
  `useConsoleLang()` (`features/console/ui/lang.tsx`). No page under `/ops` needs that.
- Words follow lc-up, the CRM the centre is leaving, so the desk reads the same words as before.
- Script is Uzbek Latin with the ASCII apostrophe, as lc-up writes it: O'qituvchi, To'lov, so'm, Ma'lumot.
  Do not use `ʻ` (U+02BB) or `’`. Search (`compact` in `features/console/commands.ts`) treats all three alike.
- Numbers, dates and money come from `features/console/ui/uz.ts`:
  - `uzDate("2026-12-01")` → "1-dekabr, 2026", and `uzDateShort` → "1-dekabr";
  - `uzMonth(12)` → "dekabr";
  - `UZ_WEEKDAYS_SHORT` → Du Se Ch Pa Ju Sh Ya;
  - `uzMoney(35000)` → "35,000 so'm" — digits grouped by commas and "so'm" after the amount, as lc-up writes
    "-1,478,000 so'm"; in a table the cell says "so'm" after its number, not the column's head;
  - `uzCount(588, "talaba")` → "588 ta talaba".
- Uzbek has no plural after a number: "5 ta talaba", never "5 ta talabalar". A noun alone in a heading is plural:
  "Talabalar".
- Month names are lower case inside a date ("1-dekabr"). They are capitalised only at the start of a line ("Dekabr").
- Buttons are verbs or verb nouns, as lc-up writes them: "Saqlash", "Qo'shish", "Yangi talaba qo'shish".
  Headings are nouns: "Talabalar", "Xarajatlar".
- Table heads are written in sentence case ("To'lov usuli") and shown as written, regular weight, as lc-up shows its
  list heads (2026-12-02).
- Proper names stay as they are: MasterSAT, lc-up, Telegram, SMS, Excel, Midterm, Mock, SAT, Math, English,
  Foundation, Junior, Middle, Senior.

## People and places

| English | O'zbekcha |
|---|---|
| Dashboard (the place) | Dashboard |
| Today (the dashboard page) | Bugun |
| Student / Students | Talaba / Talabalar |
| Public user(s) | Ommaviy foydalanuvchi(lar) |
| Lead(s) | Lid(lar) |
| Group(s) | Guruh(lar) |
| Class (a group) | Guruh |
| Room | Xona |
| Teacher(s) | O'qituvchi(lar) |
| Support teacher | Yordamchi o'qituvchi |
| Staff | Xodimlar |
| Employee | Xodim |
| Administrator | Administrator |
| Owner / Super admin | Ega / Super admin |
| Accountant | Buxgalter |
| Role / Position | Lavozim |
| Permission(s) | Ruxsat(lar) |
| Access | Ruxsatlar |
| Branch(es) | Filial(lar) |
| Region | Hudud |
| Office (settings group) | Ofis |
| System (settings group) | Tizim |
| Settings | Sozlamalar |
| Parent | Ota-ona |
| Account (a login) | Akkaunt |
| User | Foydalanuvchi |
| Profile | Profil |
| Profile and account | Profil va hisob |

## Teaching

| English | O'zbekcha |
|---|---|
| Learning (the place) | Ta'lim |
| Course | Kurs |
| Level | Daraja |
| Subject | Fan |
| Lesson(s) | Dars(lar) |
| Timetable | Dars jadvali |
| Attendance | Davomat |
| Present | Keldi |
| Absent | Kelmadi |
| Late | Kechikdi |
| Excused | Sababli |
| Homework | Uy vazifasi |
| Classwork | Sinf ishi |
| Journal(s) | Jurnal(lar) |
| Midterm results | Midterm natijalari |
| Mock exams / sittings | Mock imtihonlar |
| Exam date(s) | Imtihon sana(lar)i |
| Exam | Imtihon |
| Score | Ball |
| Result(s) | Natija(lar) |
| Event(s) | Tadbir(lar) |
| Survey(s) | So'rovnoma(lar) |
| Story / Stories | Stori / Storilar |
| Telegram posts | Telegram postlar |
| Support hours | Support soatlari |
| Reward shop / Market | Market |
| Coins | Tangalar |
| Trial / Demo lesson | Demo dars |
| Demo students | Demo talabalar |
| Not on class list | Ro'yxatda yo'q |
| lc-up link | lc-up bog'lanishi |
| Mobile app | Mobil ilova |
| Broadcast | E'lon yuborish |
| Notification(s) | Bildirishnoma(lar) |
| Toolbox (test copy) | Toolbox |
| Design (the design page) | Dizayn |

## Money

| English | O'zbekcha |
|---|---|
| Finance | Moliya |
| Cash desk / Ledger | Kassa |
| Payment(s) | To'lov(lar) |
| Pay / Take a payment | To'lov qabul qilish |
| Refund | Qaytarish |
| Void (a payment) | Bekor qilish |
| Expense(s) | Xarajat(lar) |
| Variable / fixed expenses | O'zgaruvchi / O'zgarmas xarajatlar |
| Expense type / Category | Xarajat turi / Tur |
| Extra income | Qo'shimcha daromad |
| Income | Daromad |
| Salary | Ish haqi |
| Bonus / Fine | Bonus / Jarima |
| Debtor(s) | Qarzdor(lar) |
| Debt | Qarz |
| Debt warning (SMS) | Qarz eslatmasi |
| Balance | Balans |
| Top up | Hisobni to'ldirish |
| Discount | Chegirma |
| Personal price | Shaxsiy narx |
| Price | Narx |
| Amount | Summa |
| Total | Jami |
| Total: 35,000 so'm | Jami: 35,000 so'm |
| Method (of payment) | To'lov usuli |
| Cash / Card / Transfer | Naqd / Karta / O'tkazma |
| Where it came from | Qayerdan olinganligi |
| Reports | Hisobotlar |
| Overview | Umumiy |
| Frozen | Muzlatilgan |
| Freeze / Unfreeze | Muzlatish / Muzdan chiqarish |
| Paid | To'langan |
| Owes | Qarzi bor |
| sum (currency) | so'm |

## SMS and messages

| English | O'zbekcha |
|---|---|
| SMS | SMS |
| Journal (SMS log) | Jurnal |
| Campaign(s) | Kampaniya(lar) |
| SMS campaign | SMS kampaniya |
| Template(s) | Shablon(lar) |
| Message | Xabar |
| Send | Yuborish |
| Sent | Yuborildi |
| Failed (to send) | Yuborilmadi |
| Recipient(s) | Qabul qiluvchi(lar) |

## Status words

| English | O'zbekcha |
|---|---|
| Status | Holat |
| Active | Faol |
| Inactive | Faol emas |
| Left (a group) | Chiqib ketgan |
| Archived | Arxivlangan |
| Archive | Arxiv |
| New | Yangi |
| Pending / Waiting | Kutilmoqda |
| Done | Tayyor |
| Approved | Tasdiqlangan |
| Rejected | Rad etilgan |
| Read-only | Faqat o'qish |
| Test (badge) | TEST |
| Demo (badge) | DEMO |

## Actions (buttons and menus)

| English | O'zbekcha |
|---|---|
| Add | Qo'shish |
| Add new student | Yangi talaba qo'shish |
| New (top bar) | Yangi |
| New group | Yangi guruh |
| Create | Yaratish |
| Save | Saqlash |
| Saving… | Saqlanmoqda… |
| Saved | Saqlandi |
| Cancel | Bekor qilish |
| Delete | O'chirish |
| Remove | Olib tashlash |
| Edit | Tahrirlash |
| Close | Yopish |
| Open | Ochish |
| Back | Orqaga |
| Confirm | Tasdiqlash |
| Yes / No | Ha / Yo'q |
| OK / Done | Tayyor |
| Undo | Ortga qaytarish |
| Retry / Try again | Qayta urinish |
| Refresh | Yangilash |
| Copy | Nusxa olish |
| Copied | Nusxa olindi |
| Print | Chop etish |
| Download | Yuklab olish |
| Upload | Yuklash |
| Import | Import qilish |
| Export to Excel | Excelga eksport qilish |
| Send | Yuborish |
| Select / Choose | Tanlash / Tanlang |
| Select all | Barchasini tanlash |
| Clear selection | Tanlovni bekor qilish |
| Apply | Qo'llash |
| Show / Hide | Ko'rsatish / Yashirish |
| More (a menu) | Yana |
| Less | Kamroq |
| Show more | Ko'proq ko'rsatish |
| Details | Batafsil |
| Actions | Amallar |
| Log out | Chiqish |
| Logging out… | Chiqilmoqda… |
| Switch to Builder | Builder'ga o'tish |
| Manage branches | Filiallarni boshqarish |

## Lists, search and filters

| English | O'zbekcha |
|---|---|
| Search | Qidirish |
| Search… (placeholder) | Qidirish… |
| Sections (⌘K) | Bo'limlar |
| Pages (⌘K group) | Sahifalar |
| Filter / Filters | Filtr / Filtrlar |
| Clear (filters) | Tozalash |
| By teacher | O'qituvchi bo'yicha |
| By course | Kurs bo'yicha |
| Choose a group | Guruhni tanlang |
| All | Barchasi |
| All branches | Barcha filiallar |
| All students | Barcha talabalar |
| None | Yo'q |
| Not set | Belgilanmagan |
| Required | Majburiy |
| Optional | ixtiyoriy |
| From / To | Dan / Gacha |
| Name | Ism |
| Full name | F.I.Sh. |
| Phone | Telefon |
| Note / Comment | Izoh |
| Reason | Sabab |
| Date | Sana |
| Time | Vaqt |
| Period | Davr |
| No. (row number) | T/R |
| 1–20 of 588 students | 1–20 / 588 ta talaba |
| Rows per page: 20 | 20 tadan |
| Page 2 | 2-sahifa |
| Previous / Next page | Oldingi / Keyingi sahifa |
| 3 selected | 3 ta tanlandi |
| Nothing found / No data | Ma'lumot topilmadi |
| Loading… | Yuklanmoqda… |
| Something went wrong | Xatolik yuz berdi |
| Couldn't load the list | Xatolik yuz berdi: ro'yxat yuklanmadi |
| Searching… | Qidirilmoqda… |

## Dates and time

| English | O'zbekcha |
|---|---|
| Today | Bugun |
| Yesterday | Kecha |
| Tomorrow | Ertaga |
| Day / Week / Month / Year | Kun / Hafta / Oy / Yil |
| This week | Shu hafta |
| This month | Shu oy |
| Last 7 days | Oxirgi 7 kun |
| Last 30 days | Oxirgi 30 kun |
| Dates… (custom period) | Sanalar… |
| Pick a date | Sanani tanlang |
| Previous / Next month | Oldingi / Keyingi oy |
| January … December | yanvar, fevral, mart, aprel, may, iyun, iyul, avgust, sentabr, oktabr, noyabr, dekabr |
| Mo Tu We Th Fr Sa Su | Du Se Ch Pa Ju Sh Ya |
| Monday … Sunday | Dushanba, Seshanba, Chorshanba, Payshanba, Juma, Shanba, Yakshanba |
| 1 December 2026 | 1-dekabr, 2026 |
| Tashkent time | Toshkent vaqti |

## Shell (sidebar, top bar, menus)

| English | O'zbekcha |
|---|---|
| Skip to content | Asosiy qismga o'tish |
| Admin sections (nav label) | Admin bo'limlari |
| Breadcrumb | Joylashuv |
| Timetable of all groups | Barcha guruhlarning dars jadvali |
| Create new (+ New menu) | Yangi yaratish |
| Branch: … | Filial: … |
| Account (user menu) | Hisob |
| Theme / Light / Dark / System | Mavzu / Yorug' / Qorong'i / Tizim |
| Keyboard | Klaviatura |
| Keyboard shortcuts | Tezkor tugmalar |
| Jump to a section | Bo'limga o'tish |
| More sections (phone sheet) | Boshqa bo'limlar |
| Close menu | Menyuni yopish |
| Dismiss (a toast) | Yopish |
| Results | Natijalar |
| move / open / close (⌘K footer) | tanlash / ochish / yopish |

## Words the pages added (2026-12-02, page work)

The page work met these terms; they are now the contract too. Where two areas had chosen differently, the first
word below is the one kept.

| English | O'zbekcha |
|---|---|
| Seat (a student's place in a group) | O'rin |
| Freeze / Return from freeze | Muzlatish / Muzdan chiqarish |
| Leave a group / Move to another group | Guruhdan chiqarish / Ko'chirish |
| Activate | Faollashtirish |
| Exempt from the debt freeze | Muzlatishdan ozod (never "Istisno") |
| Register (attendance sheet) | Jurnal |
| Came 8 of 8 | Keldi: 8 / 8 |
| 9 of 10 (any fraction) | 9 / 10 |
| Not marked / Closed unmarked | Belgilanmagan / Belgilanmay yopilgan |
| In progress / Next / Ended | Davom etmoqda / Keyingi / Tugagan |
| Room 301 / No room | 301-xona / Xonasiz |
| Odd / Even days | Toq / Juft kunlar |
| Centre holiday | Markaz dam olish kuni |
| Cancel / Move a lesson | Darsni bekor qilish / Darsni ko'chirish |
| Adjustment (ledger) | Tuzatish |
| Charge (ledger row) | Yechib olish |
| Money in / Money out | Kirim / Chiqim |
| Balance after | Qoldiq |
| Take a payment | To'lov qabul qilish |
| Sync / Dry run | Sinxronlash / Sinov |
| Pair, link (lc-up) / Linked | Bog'lash / Bog'langan |
| Needs you | E'tibor talab qiladi |
| Admin console (page eyebrow) | Admin panel |
| Username | Login |
| First / Last name | Ism / Familiya |
| Session (support) | Mashg'ulot |
| Practice test | Amaliy test (never "mashq testi") |
| Draft / Publish / Published | Qoralama / Nashr qilish / Nashr qilingan |
| Scheduled | Rejalashtirilgan |
| Passed / Failed (an exam) / Retake | O'tdi / Yiqildi / Qayta topshirish |
| Pass mark | O'tish bali |
| Grant access / Revoke | Ruxsat berish / Bekor qilish |
| Source | Manba |
| Test copy / Time machine | Test nusxa / Vaqt mashinasi |
| Delivered / Not delivered (SMS) | Yetkazildi / Yetkazilmadi |
| Operator rejected | Operator rad etdi |
| Chart / Table (toggle) | Grafik / Jadval |

## Student and group pages, made plain (2026-12-02, "chalkash … tushunishga oson qiling")

An explanation is an ⓘ with a tooltip, or the tooltip of a closed action — never a grey sentence in a card.

| English | Admin panel |
|---|---|
| Phone number (card row) | Telefon raqam: |
| Date the student was added | Talaba qo'shilgan sana: |
| Balance (figure under its pill) | balans (so'm) |
| Coins (figure under its pill) | ta tanga |
| Lesson days (full names) | Dars kunlari: Dushanba, Chorshanba, Juma |
| Time (a lesson's) | Vaqt: 16:00 - 18:00 |
| Start date (a group's) | Boshlanish sanasi |
| Status (a seat's) | Holati |
| Linked to lc-up (ⓘ by the ID) | lc-up bilan bog'langan |
| Synced from lc-up (⟳ tooltip) | lc-up'dan sinxronlanadi |
| lc-up runs this seat / group (closed action) | Bu o'rinni / Bu guruhni lc-up boshqaradi: lc-up'da o'zgartiring. |
| Payments are entered in lc-up for now | Hozircha to'lovlar lc-up'da kiritiladi. (was "O'tishgacha …") |
| Payment … for 2026-10 (History) | To'lov 650,000 so'm · 2026-yil oktabr uchun |
| Refund / Extra payment (History) | Qaytarilgan to'lov / Qo'shimcha to'lov |
| History filter: seats | Guruhlar (was "O'rin") |
| No weekday stands out (attendance) | Qoldirilgan darslar biror kunga to'planib qolmagan. |
| Known to us (Telegram) | MasterSAT akkaunti (was "bizda ma'lum") |
| The bot watches (Telegram) | bot nazorat qiladi (was "kuzatadi") |
| More (tabs that do not fit) | Yana |
