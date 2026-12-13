/**
 * Help centre articles. Plain data so the pages stay simple and the text is
 * easy to edit. Keep each article short, task-based and in plain words.
 * Block kinds: p (paragraph), steps (numbered list), list (bullets), tip.
 */
export type HelpBlock = { p: string } | { steps: string[] } | { list: string[] } | { tip: string };
export type HelpArticle = { slug: string; title: string; summary: string; category: string; sections: { heading?: string; blocks: HelpBlock[] }[] };

export const HELP_CATEGORIES = ["Getting started", "Quotations", "Customers and products", "Money", "Team and account"] as const;

export const HELP_ARTICLES: HelpArticle[] = [
  {
    slug: "getting-started",
    title: "Set up Quotexa in 10 minutes",
    summary: "Create your account, add your business details and send your first quotation.",
    category: "Getting started",
    sections: [
      {
        blocks: [
          { p: "Every new business gets a 14-day free trial of the Professional plan. No card is needed." },
          {
            steps: [
              "Go to quotexa.in and click Start free trial. Enter your name, email and a password.",
              "Open the email from Quotexa and click Confirm email. Check your spam folder if you can't see it.",
              "Fill in your business name, GSTIN (if you have one) and address. Your state decides whether quotes show CGST + SGST or IGST.",
              "Upload your logo. It appears on every quotation PDF and on the page your customer sees.",
              "Add a few products or services, or skip this and type items straight into your first quotation.",
              "Click Quotations > New quotation, pick a customer, add items and save. Then click Send.",
            ],
          },
          { tip: "You can change everything later under Settings > Business profile and Settings > Quotation settings." },
        ],
      },
    ],
  },
  {
    slug: "create-a-quotation",
    title: "Create a quotation",
    summary: "Add items, discounts, charges and terms. Totals and GST are worked out for you.",
    category: "Quotations",
    sections: [
      {
        blocks: [
          {
            steps: [
              "Open Quotations and click New quotation.",
              "Choose the customer (or add a new one), a title such as \"Modular kitchen, 3BHK\" and the validity date.",
              "Add items from your catalogue or type a custom item. Set quantity, and a discount on any line if needed.",
              "Add charges such as installation, delivery or packaging. GST is added to them too.",
              "Add a discount on the whole quotation if you like. It is shared across the lines to the paisa.",
              "Check the totals on the right, add terms and notes, and click Save.",
            ],
          },
          { p: "Quotexa reloads catalogue prices and GST every time you save, so a quotation always uses your latest prices. Internal notes are never shown to the customer." },
        ],
      },
      {
        heading: "Edit, duplicate and versions",
        blocks: [
          { p: "Drafts can be edited freely. If you edit a quotation you already sent, Quotexa keeps the old version and starts a new one, so you always know what the customer saw. Use Duplicate to start a new quotation from an old one with today's prices." },
          { p: "Accepted, rejected, expired and cancelled quotations can't be edited. Duplicate them instead." },
        ],
      },
      {
        heading: "Quotation numbers",
        blocks: [{ p: "Numbers are given automatically, for example QT/2026-27/0001. Change the format and starting number under Settings > Quotation settings." }],
      },
    ],
  },
  {
    slug: "send-a-quotation",
    title: "Send a quotation by link, email or WhatsApp",
    summary: "Your customer gets a private page to view, download, accept or ask for changes.",
    category: "Quotations",
    sections: [
      {
        blocks: [
          {
            steps: [
              "Open the quotation and click Send.",
              "Tick Email to send it to the customer's email address, and WhatsApp to send it to their mobile number.",
              "Click Create link and send. You'll also see the link itself, ready to copy or share from your own WhatsApp.",
            ],
          },
          { p: "The customer doesn't need an account. On their page they can read the quotation, download the PDF, accept it with their name, reject it with a reason, or ask for changes. You get a notification when they open it and when they respond." },
          { tip: "Only the newest link works. If you send again, older links stop working, which keeps an outdated price from being accepted." },
        ],
      },
      {
        heading: "WhatsApp messages",
        blocks: [
          { p: "On the Professional and Business plans, Quotexa can send the quotation straight to your customer on WhatsApp from the Quotexa WhatsApp number. The message says it is from your business. You can see on the quotation page whether it was delivered and read." },
          { p: "If the customer replies on WhatsApp, you get a notification in Quotexa with their message and number, so you can call or message them back from your own phone." },
          { p: "For a quotation that's waiting for an answer, click WhatsApp reminder to nudge the customer. Each plan includes a number of WhatsApp messages a month, shown under Settings > Plan and billing." },
          { tip: "Phone numbers should be 10-digit Indian mobile numbers, or include the country code (for example +971...) for customers abroad." },
        ],
      },
      {
        heading: "Turn off a link",
        blocks: [{ p: "Click Turn off link on the quotation. The customer can no longer open it. Sending again creates a new link." }],
      },
    ],
  },
  {
    slug: "approvals-and-pricing-rules",
    title: "Approvals and pricing rules",
    summary: "Protect your margins: require approval for big discounts and set automatic prices.",
    category: "Quotations",
    sections: [
      {
        heading: "Approval rules",
        blocks: [
          { p: "Under Settings > Approval rules, add rules such as \"discount above 10% needs the owner\" or \"margin below 15% needs a manager\". Rules can check the discount, margin, quotation total or any single line discount." },
          { p: "A quotation that matches a rule must be submitted for approval before it can be sent. Approvers see it under Approvals, and can approve or reject with a comment. People can't approve their own quotations unless they are the owner." },
        ],
      },
      {
        heading: "Pricing rules",
        blocks: [
          { p: "Under Settings > Pricing rules, give automatic discounts by quantity (for example 5% off for 10 or more), by customer, by category or by product, with start and end dates. Quotexa applies the best matching rule to each line when you save." },
        ],
      },
    ],
  },
  {
    slug: "follow-ups",
    title: "Follow-ups and reminders",
    summary: "Never forget to call back: schedule follow-ups and get a daily list.",
    category: "Quotations",
    sections: [
      {
        blocks: [
          { p: "On any quotation or customer, click New follow-up and choose call, visit, WhatsApp, email or meeting, with a date and time and who should do it." },
          { p: "The Follow-ups page shows everything due, with overdue items first. Mark a follow-up done and write what happened." },
          { p: "Every morning at 9:00 AM India time, each person gets an email listing their follow-ups due that day and quotations about to expire. Quotations past their validity date are marked expired automatically." },
        ],
      },
    ],
  },
  {
    slug: "customers-and-products",
    title: "Customers, products and services",
    summary: "Keep your customer list and price list in one place.",
    category: "Customers and products",
    sections: [
      {
        heading: "Customers",
        blocks: [
          { p: "Add customers with phone, email, GSTIN and billing and shipping address. Each customer's page shows their quotations, payments and history." },
          { p: "Sales executives see only the customers assigned to them. Owners, admins and managers see everyone." },
        ],
      },
      {
        heading: "Products and services",
        blocks: [
          { p: "Add products, services and charges (installation, delivery) with SKU, HSN/SAC, unit, cost price, selling price and GST rate. Group them in categories and sub-categories, add photos, and add variants with their own prices." },
          { tip: "Entering cost price lets Quotexa show your profit and margin on every quotation, and warn you when a margin is too low." },
        ],
      },
    ],
  },
  {
    slug: "payments",
    title: "Record payments and collect online",
    summary: "Track advances and part-payments, send Razorpay payment links and print receipts.",
    category: "Money",
    sections: [
      {
        heading: "Record a payment",
        blocks: [
          { p: "On the quotation, click Record payment. Choose the mode (UPI, bank transfer, cash, cheque, card), date and reference. Advances before acceptance and part-payments are fine. Quotexa won't let anyone record more than the balance due." },
          { p: "Each payment gets a receipt number and a receipt PDF. If a cheque bounces, Void the payment with a reason; the receipt stays on record marked VOID." },
        ],
      },
      {
        heading: "Payment links",
        blocks: [
          { p: "Click Payment link, enter the advance or balance, and share the link (you can tick WhatsApp to send it directly). The customer pays by UPI, card or net banking on Razorpay's secure page. When they pay, the payment and receipt are recorded automatically and you get a notification." },
        ],
      },
      {
        heading: "Reports",
        blocks: [{ p: "Reports shows quoted, accepted and received amounts by month, conversion rate, outstanding payments and discounts, with CSV download. The Business plan adds profit by product and a sales team table." }],
      },
    ],
  },
  {
    slug: "team-and-roles",
    title: "Invite your team and set roles",
    summary: "Owner, admin, manager and sales executive: who can do what.",
    category: "Team and account",
    sections: [
      {
        blocks: [
          { p: "Go to Settings > Team and click Invite. The person gets an email with a link that works for 7 days. If the email doesn't arrive, copy the link shown and send it on WhatsApp." },
          {
            list: [
              "Owner: everything, including plan and billing and transferring ownership.",
              "Admin: everything except billing and ownership.",
              "Manager: all quotations and customers, approvals, reports.",
              "Sales executive: their own customers, quotations and follow-ups.",
            ],
          },
          { p: "To remove someone, open Settings > Team and choose Remove access. Their past work stays in your records." },
        ],
      },
    ],
  },
  {
    slug: "plans-and-billing",
    title: "Plans, trial and billing",
    summary: "What happens when the trial ends, how to upgrade and how to cancel.",
    category: "Team and account",
    sections: [
      {
        blocks: [
          { p: "Your 14-day trial includes everything in the Professional plan. When it ends, you can still sign in, see all your data and edit drafts, but you can't create or send new quotations until you choose a plan." },
          { p: "The owner chooses a plan under Settings > Plan and billing, monthly or yearly (yearly costs 10 months, so 2 months are free). Payment is by card or UPI autopay through Razorpay. If a renewal fails, Razorpay retries for a few days and everything keeps working meanwhile." },
          { p: "You can cancel at any time. Your plan stays active until the end of the period you paid for. See our cancellation and refund policy for details." },
        ],
      },
    ],
  },
  {
    slug: "account-and-security",
    title: "Sign-in, password and data security",
    summary: "Reset your password and how your data is protected.",
    category: "Team and account",
    sections: [
      {
        heading: "Forgot your password",
        blocks: [{ steps: ["On the sign-in page, click Forgot password.", "Enter your email and open the link we send you (it works for 1 hour).", "Choose a new password."] }],
      },
      {
        heading: "How we protect your data",
        blocks: [
          {
            list: [
              "Each business's data is kept separate by the database itself, so one business can never see another's quotations, customers or prices.",
              "Customer links are long random codes that we store only in scrambled form, and you can turn them off at any time.",
              "Card and UPI details never reach Quotexa: payments happen on Razorpay's secure page.",
              "Data is stored in India (Mumbai) and every connection is encrypted.",
            ],
          },
        ],
      },
    ],
  },
];

export const findArticle = (slug: string) => HELP_ARTICLES.find((a) => a.slug === slug) ?? null;
