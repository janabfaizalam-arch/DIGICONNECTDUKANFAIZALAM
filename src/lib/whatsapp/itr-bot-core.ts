/**
 * WhatsApp chat for ITR filing (the ₹75 offer ad): a few warm questions,
 * then the personal apply-and-pay link, and plain answers to whatever people
 * ask on the way ("kitne ka hai?", "kya kya lagega?", "fraud to nahi?").
 *
 * Pure: the IO layer (itr-bot.ts) makes the link, saves the state and sends.
 */
import { parseCustomerName } from "@/lib/whatsapp/journey-core";

/* ── Offer ─────────────────────────────────────────────────────────────── */

/** Our fee for a simple ITR while the offer lasts; the copy stops saying it after. */
export const ITR_OFFER = { price: 75, until: new Date("2026-12-31T23:59:59+05:30") } as const;

export const offerLive = (now: Date) => now.getTime() <= ITR_OFFER.until.getTime();

/**
 * Our ITR ads, by Meta ad ID. A WhatsApp Status ad sends no ad text with the
 * chat (the headline arrives as "Status ad"), so the ad ID is how we know the
 * chat came from an ITR ad. Add the ID of every new ITR ad here.
 */
export const ITR_AD_IDS: ReadonlySet<string> = new Set(["120253870547880116"]);

/* ── Types ─────────────────────────────────────────────────────────────── */

export type ItrLang = "hi" | "hinglish";

export type ItrStep = "name" | "income" | "pan" | "done" | "stopped";

export type ItrIncome = "salary" | "business" | "pension" | "other" | "none";

export type ItrState = {
  step: ItrStep;
  retries: number;
  lang: ItrLang;
  data: { name?: string; income?: ItrIncome; hasPan?: boolean };
  startedAt: string;
  updatedAt: string;
  /** The team was told about this chat (once is enough). */
  notified?: boolean;
};

export type ItrMessage =
  | { kind: "text"; body: string }
  | { kind: "interactive"; interactive: Record<string, unknown>; preview: string };

export type ItrInput = {
  type: string;
  text: string | null;
  replyId: string | null;
  profileName: string | null;
  staffRepliedRecently: boolean;
  optedOut: boolean;
  state: ItrState | null;
  now: Date;
  /** Headline and body of the ad the chat came from, if any. */
  adText?: string | null;
  /** Meta ad ID the chat came from, if any. */
  adId?: string | null;
  /**
   * Another flow owns the chat now (the customer started MSME or another
   * service after this ITR chat ended): a finished ITR chat stays quiet.
   */
  otherFlowActive?: boolean;
};

export type ItrDecision =
  | { action: "none"; reason: string }
  | {
      action: "send";
      messages: ItrMessage[];
      nextState: ItrState;
      /** Tell the team: this chat needs a person. */
      notify: string | null;
      /** Make the personal apply-and-pay link and send it after these messages. */
      sendApplyLink?: boolean;
    };

export const ITR_IDS = {
  start: "itr_start",
  income: { salary: "itr_inc_salary", business: "itr_inc_business", pension: "itr_inc_pension", other: "itr_inc_other", none: "itr_inc_none" },
  panYes: "itr_pan_yes",
  panNo: "itr_pan_no",
  call: "itr_call",
} as const;

const ACTIVE: ItrStep[] = ["name", "income", "pan"];

export function readItrState(metadata: Record<string, unknown> | null | undefined): ItrState | null {
  const raw = metadata?.itr_bot;
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const steps: ItrStep[] = [...ACTIVE, "done", "stopped"];
  if (!steps.includes(r.step as ItrStep)) return null;
  const data = (r.data && typeof r.data === "object" ? r.data : {}) as ItrState["data"];
  return {
    step: r.step as ItrStep,
    retries: Number(r.retries ?? 0) || 0,
    lang: r.lang === "hi" ? "hi" : "hinglish",
    data,
    startedAt: String(r.startedAt ?? ""),
    updatedAt: String(r.updatedAt ?? ""),
    ...(r.notified ? { notified: true } : {}),
  };
}

/* ── Words ─────────────────────────────────────────────────────────────── */

const RE_TRIGGER = /(\bitr\b|income\s*-?\s*tax|incometax|आयकर|इनकम\s*टैक्स|आई\s*टी\s*आर|आईटीआर|tax\s*return|\breturn\s*(file|bhar)|रिटर्न)/i;
const RE_EXIT = /^\s*(menu|मेनू|cancel|band karo|बंद करो|stop)\s*[.!]*\s*$/i;
const RE_YES = /^\s*(haan|han|ha|haa|haanji|hanji|yes|y|ji|ji haan|ji ha|hai|h|he|ok|okay|theek|bilkul|हाँ|हां|जी|जी हाँ|है)\s*[.!🙏👍]*\s*$/i;
const RE_NO = /^\s*(nahi|nahin|nhi|nai|na|no|n|नहीं|नही|ना)\b[\s\S]{0,20}$/i;
const RE_GREETING = /^\s*(hi+|hello+|helo|hey|hlo|namaste|namaskar|नमस्ते|नमस्कार|good\s*(morning|evening|afternoon)|ram\s*ram|राम राम|salam|assalam\S*|sat\s*sri\s*akal)\s*[.!🙏]*\s*$/i;
const RE_AD_GREETING = /^\s*(hello! can i get more info on this\?|नमस्ते! क्या मुझे इस बारे में और पता चल सकता है\?)\s*$/i;
/** Words that make a reply a sentence, not a name ("Pan card nahin hai"). */
const RE_NOT_A_NAME = /(\b(pan|card|aadhaar|aadhar|adhar|itr|tax|income|form|file|nahi|nahin|nhi|kya|kaise|kitna|kitne|chahiye|chaiye|karna|karwana|bharna|refund|payment|fraud|froud)\b|पैन|कार्ड|आधार|नहीं|क्या|कैसे|कितना|चाहिए)/i;
const RE_NO_PAN = /(pan|पैन).{0,20}(nahi|nahin|nhi|nai|no|नहीं|नही)|(nahi|nahin|nhi|no|नहीं).{0,10}(pan|पैन)/i;
const RE_THANKS = /^\s*(thanks?|thank\s*you|thx|ty|shukriya|dhanyavaad|dhanyawad|dhanywad|धन्यवाद|शुक्रिया|🙏+|👍+|ok\s*thanks?)\s*[.!🙏👍]*\s*$/i;

/** The things people ask, in the words they use. Order matters: the first match answers. */
const FAQ: Array<{ id: FaqId; re: RegExp }> = [
  { id: "human", re: /(call\s*(karo|kar|kijiye|me|mujhe|back)|phone\s*(karo|kijiye)|baat\s*(karni|karao|karwao|krni)|insaan|human|agent|team se|कॉल|फोन कर|बात कर)/i },
  { id: "angry", re: /(fraud|froud|farji|fake|chor|dhokha|dhoka|thag|loot|pagal|bakwas|bekar|धोखा|फ्रॉड|फर्जी|ठग|चोर|लूट|बकवास)/i },
  { id: "trust", re: /(asli|bharosa|bharosemand|trust|safe|secure|bharose|genuine|real\s*hai|kya\s*(ye\s*)?sahi|भरोसा|असली|सुरक्षित)/i },
  { id: "notice", re: /(notice|नोटिस|demand|scrutiny)/i },
  { id: "refund", re: /(refund|रिफंड|paisa\s*wapas|paise\s*wapas|wapas\s*(milega|aayega|aaega)|वापस)/i },
  { id: "status", re: /(status|स्टेटस|ho\s*gaya\s*kya|hua\s*kya|kab\s*hoga\s*mera|bhar\s*diya|file\s*ho\s*gaya)/i },
  { id: "late", re: /(last\s*date|deadline|antim\s*tithi|aakhri|akhri|late\s*fee|penalty|jurmana|जुर्माना|लेट\s*फीस|अंतिम|belated|31\s*(dec|दिस))/i },
  { id: "old_years", re: /(purana|purane|pichhl|pichl|peechle|2\s*saal|teen\s*saal|kai\s*saal|previous\s*year|old\s*year|itr-?u|updated\s*return|पुराना|पिछले)/i },
  { id: "documents", re: /(document|docs?\b|kagaz|kagzat|kaagaz|kya\s*kya\s*(lagega|chahiye|chaiye|dena)|kya\s*(chahiye|chaiye|lagega)|form\s*16|kागज|कागज|दस्तावेज|डॉक्यूमेंट|क्या क्या)/i },
  { id: "time", re: /(kitne\s*din|kitna\s*time|kitne\s*time|kab\s*tak|kitni\s*der|how\s*long|time\s*lagega|कितने\s*दिन|कब\s*तक|कितना\s*समय)/i },
  { id: "price", re: /(kitne\s*ka|kitna\s*(lagega|hai|h|paisa|charge)|kitne\s*(paise|rupay|rupaye|rs)|price|fees?\b|charge|cost|\brate\b|paisa\s*kitna|₹|\brs\.?\b|कितने\s*का|कितना|फीस|शुल्क|दाम|पैसे)/i },
  { id: "payment", re: /(upi|phone\s*pe|phonepe|paytm|gpay|google\s*pay|cash|online\s*pay|payment\s*kaise|pay\s*kaise|पेमेंट)/i },
  { id: "process", re: /(kaise\s*(hoga|karenge|karte|bharenge)|process|tarika|aana\s*padega|ghar\s*(baithe|se)|online\s*hoga|dukaan\s*aana|office\s*aana|कैसे\s*होगा|घर\s*बैठे)/i },
  { id: "no_income", re: /(income\s*nahi|income\s*nhi|kamai\s*nahi|naukri\s*nahi|berozgar|student|housewife|grihini|nil\s*return|zero\s*return|आमदनी\s*नहीं|कमाई\s*नहीं|गृहिणी)/i },
  { id: "need", re: /(zaroori|jaruri|jaroori|kyu\s*(bhare|bharna|karna)|kyon|fayda|faida|benefit|kya\s*fayda|ज़रूरी|जरूरी|फायदा)/i },
  { id: "who", re: /(kaun\s*(ho|hai|h)|kahan\s*se|kaha\s*se|aap\s*kaun|company|address|kahan\s*(ho|hai)|office\s*kahan|कौन\s*हो|कहाँ\s*से)/i },
  { id: "pan_link", re: /(pan.{0,15}(aadhaar|aadhar|adhar)\s*link|link.{0,10}pan|पैन.{0,10}आधार)/i },
];

type FaqId =
  | "human" | "angry" | "trust" | "notice" | "refund" | "status" | "late" | "old_years" | "documents"
  | "time" | "price" | "payment" | "process" | "no_income" | "need" | "who" | "pan_link";

export function itrFaq(text: string | null): FaqId | null {
  const t = String(text ?? "");
  if (!t.trim() || t.length > 300) return null;
  return FAQ.find((f) => f.re.test(t))?.id ?? null;
}

export function isItrTrigger(text: string | null, replyId: string | null): boolean {
  return replyId === ITR_IDS.start || RE_TRIGGER.test(String(text ?? ""));
}

/** Devanagari in the message: answer in Hindi. Otherwise the Hinglish they write in. */
function langOf(text: string | null, previous: ItrLang | undefined): ItrLang {
  const t = String(text ?? "");
  const deva = t.match(/[\u0900-\u097F]/g)?.length ?? 0;
  const latin = t.match(/[A-Za-z]/g)?.length ?? 0;
  if (deva >= 2 && deva >= latin) return "hi";
  if (latin >= 3) return "hinglish";
  return previous ?? "hinglish";
}

/* ── Copy ──────────────────────────────────────────────────────────────── */

const FOOTER = "DigiConnect Dukan";
const L = (lang: ItrLang, hinglish: string, hi: string) => (lang === "hi" ? hi : hinglish);
const text = (body: string): ItrMessage => ({ kind: "text", body });

function buttons(body: string, items: Array<{ id: string; title: string }>): ItrMessage {
  return {
    kind: "interactive",
    preview: `${body}\n[${items.map((b) => b.title).join(" | ")}]`,
    interactive: {
      type: "button",
      body: { text: body },
      footer: { text: FOOTER },
      action: {
        buttons: items.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })),
      },
    },
  };
}

function list(body: string, button: string, rows: Array<{ id: string; title: string }>): ItrMessage {
  return {
    kind: "interactive",
    preview: `${body}\n[${rows.map((r) => r.title).join(" | ")}]`,
    interactive: {
      type: "list",
      body: { text: body },
      footer: { text: FOOTER },
      action: {
        button: button.slice(0, 20),
        sections: [{ title: "Options", rows: rows.slice(0, 10).map((r) => ({ id: r.id, title: r.title.slice(0, 24) })) }],
      },
    },
  };
}

/** A small, steady variety so the chat does not read like a form. */
function vary(seed: string, options: string[]): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return options[h % options.length];
}

const firstName = (name: string | undefined) => (name ? name.split(" ")[0] : "");
const ji = (data: ItrState["data"]) => (data.name ? `${firstName(data.name)} ji` : "ji");

function priceLine(lang: ItrLang, now: Date): string {
  return offerLive(now)
    ? L(lang, `🎉 31 December tak simple ITR sirf *₹${ITR_OFFER.price}* mein!`, `🎉 31 दिसंबर तक सिंपल ITR सिर्फ़ *₹${ITR_OFFER.price}* में!`)
    : L(lang, "Fees aapke case par depend karti hai, team saaf-saaf bata degi.", "फ़ीस आपके केस पर निर्भर करती है, टीम साफ़-साफ़ बता देगी।");
}

function welcome(lang: ItrLang, now: Date): ItrMessage {
  return text(
    [
      L(lang, "Ji bilkul 😊 ITR file ho jayega, aap chinta mat kijiye!", "जी बिल्कुल 😊 ITR फ़ाइल हो जाएगा, आप चिंता मत कीजिए!"),
      priceLine(lang, now),
      "",
      L(lang, "Bas 2–3 chhoti baatein poochhenge, ek minute lagega.", "बस 2–3 छोटी बातें पूछेंगे, एक मिनट लगेगा।"),
    ].join("\n"),
  );
}

const askName = (lang: ItrLang) => text(L(lang, "Aapka *naam* kya hai? (PAN card jaisa)", "आपका *नाम* क्या है? (PAN कार्ड जैसा)"));

function askIncome(lang: ItrLang, data: ItrState["data"], seed: string): ItrMessage {
  const thanks = data.name
    ? vary(seed, [
        L(lang, `Shukriya ${ji(data)} 🙏`, `शुक्रिया ${ji(data)} 🙏`),
        L(lang, `Bahut achha ${ji(data)} 😊`, `बहुत अच्छा ${ji(data)} 😊`),
        L(lang, `Dhanyavaad ${ji(data)} 🙏`, `धन्यवाद ${ji(data)} 🙏`),
      ])
    : "";
  return list(
    `${thanks ? `${thanks}\n` : ""}${L(lang, "Aapki *income kahan se* aati hai?", "आपकी *आमदनी कहाँ से* आती है?")}`,
    L(lang, "Chuniye", "चुनिए"),
    [
      { id: ITR_IDS.income.salary, title: L(lang, "Naukri / Salary", "नौकरी / सैलरी") },
      { id: ITR_IDS.income.business, title: L(lang, "Business / Dukaan", "बिज़नेस / दुकान") },
      { id: ITR_IDS.income.pension, title: L(lang, "Pension", "पेंशन") },
      { id: ITR_IDS.income.other, title: L(lang, "Kheti / Majdoori / Other", "खेती / मज़दूरी / अन्य") },
      { id: ITR_IDS.income.none, title: L(lang, "Income nahi / Pata nahi", "आमदनी नहीं / पता नहीं") },
    ],
  );
}

function askPan(lang: ItrLang, income: ItrIncome | undefined): ItrMessage {
  const note: Record<ItrIncome, string> = {
    salary: L(lang, "Salary wale ka ITR sabse aasaan hota hai 👍", "सैलरी वालों का ITR सबसे आसान होता है 👍"),
    business: L(lang, "Dukaan / business ka ITR bhi ho jayega 👍", "दुकान / बिज़नेस का ITR भी हो जाएगा 👍"),
    pension: L(lang, "Pension wale ka ITR bhi aasaan hai 👍", "पेंशन वालों का ITR भी आसान है 👍"),
    other: L(lang, "Koi baat nahi, ye bhi ho jayega 👍", "कोई बात नहीं, ये भी हो जाएगा 👍"),
    none: L(lang, "Income kam ho ya na ho, *NIL ITR* bhi bharte hain, aage loan aur visa mein kaam aata hai 👍", "आमदनी कम हो या न हो, *NIL ITR* भी भरते हैं, आगे लोन और वीज़ा में काम आता है 👍"),
  };
  return buttons(
    `${income ? `${note[income]}\n\n` : ""}${L(lang, "Aapke paas *PAN card* hai?", "आपके पास *PAN कार्ड* है?")}`,
    [
      { id: ITR_IDS.panYes, title: L(lang, "Haan, hai", "हाँ, है") },
      { id: ITR_IDS.panNo, title: L(lang, "Nahi hai", "नहीं है") },
    ],
  );
}

function linkIntro(lang: ItrLang, data: ItrState["data"], now: Date): ItrMessage {
  return text(
    [
      L(lang, `Badhiya ${ji(data)} 👍 Bas aakhri step!`, `बढ़िया ${ji(data)} 👍 बस आख़िरी स्टेप!`),
      L(
        lang,
        `Neeche aapka *personal link* aa raha hai. Usme details bhar dijiye${offerLive(now) ? ` aur *₹${ITR_OFFER.price}* pay kar dijiye` : ""}.`,
        `नीचे आपका *पर्सनल लिंक* आ रहा है। उसमें जानकारी भर दीजिए${offerLive(now) ? ` और *₹${ITR_OFFER.price}* पे कर दीजिए` : ""}।`,
      ),
      "",
      L(lang, "📄 Ready rakhiye: PAN, Aadhaar (mobile linked), bank passbook / IFSC, aur salary ho to Form 16.", "📄 तैयार रखिए: PAN, आधार (मोबाइल लिंक), बैंक पासबुक / IFSC, और सैलरी हो तो फ़ॉर्म 16।"),
    ].join("\n"),
  );
}

function faqAnswer(id: FaqId, lang: ItrLang, now: Date): string {
  const price = offerLive(now)
    ? L(
        lang,
        `Simple ITR (salary, pension, chhota business) ki hamari fees *sirf ₹${ITR_OFFER.price}* hai, 31 December tak 🎉\nKoi chhupa hua charge nahi. Agar sarkar ki taraf se koi tax ya late fee banti hai, to wo alag hoti hai, aur wo bhi pehle hi bata denge.`,
        `सिंपल ITR (सैलरी, पेंशन, छोटा बिज़नेस) की हमारी फ़ीस *सिर्फ़ ₹${ITR_OFFER.price}* है, 31 दिसंबर तक 🎉\nकोई छुपा हुआ चार्ज नहीं। अगर सरकार की तरफ़ से कोई टैक्स या लेट फ़ीस बनती है, तो वो अलग होती है, और वो भी पहले ही बता देंगे।`,
      )
    : L(lang, "Fees aapke case par depend karti hai. Team pehle hi saaf bata degi, koi chhupa charge nahi.", "फ़ीस आपके केस पर निर्भर करती है। टीम पहले ही साफ़ बता देगी, कोई छुपा चार्ज नहीं।");
  const answers: Record<FaqId, string> = {
    price,
    documents: L(
      lang,
      "Zyada kuch nahi chahiye 😊\n• PAN card\n• Aadhaar (jisme mobile linked ho, OTP aata hai)\n• Bank passbook ya account no. + IFSC\n• Salary ho to Form 16 / salary slip\nBaaki income ki jankari hum khud nikaal lete hain.",
      "ज़्यादा कुछ नहीं चाहिए 😊\n• PAN कार्ड\n• आधार (जिसमें मोबाइल लिंक हो, OTP आता है)\n• बैंक पासबुक या खाता नंबर + IFSC\n• सैलरी हो तो फ़ॉर्म 16 / सैलरी स्लिप\nबाकी आमदनी की जानकारी हम ख़ुद निकाल लेते हैं।",
    ),
    time: L(
      lang,
      "Details milne ke baad aam taur par *24–48 ghante* mein ITR file ho jata hai ⏱️ Aapko acknowledgement bhi bhej denge.",
      "जानकारी मिलने के बाद आम तौर पर *24–48 घंटे* में ITR फ़ाइल हो जाता है ⏱️ आपको एक्नॉलेजमेंट भी भेज देंगे।",
    ),
    refund: L(
      lang,
      "Refund Income Tax department seedha aapke bank khate mein bhejta hai 💰 Aam taur par ITR verify hone ke kuch hafte baad aata hai, ye department par depend karta hai. Hum aapka refund sahi se claim karwa denge.",
      "रिफंड इनकम टैक्स विभाग सीधे आपके बैंक खाते में भेजता है 💰 आम तौर पर ITR वेरिफ़ाई होने के कुछ हफ़्ते बाद आता है, ये विभाग पर निर्भर करता है। हम आपका रिफंड सही से क्लेम करवा देंगे।",
    ),
    trust: L(
      lang,
      "Aapka sawaal bilkul sahi hai ji 🙏 Hum *DigiConnect Dukan* hain, ek private online seva kendra (sarkari vibhag nahi). ITR aapke apne PAN se, Income Tax ki official website par hi file hota hai, aur OTP aapke mobile par aata hai. Har step aapko bataya jata hai.",
      "आपका सवाल बिल्कुल सही है जी 🙏 हम *DigiConnect Dukan* हैं, एक प्राइवेट ऑनलाइन सेवा केंद्र (सरकारी विभाग नहीं)। ITR आपके अपने PAN से, इनकम टैक्स की ऑफ़िशियल वेबसाइट पर ही फ़ाइल होता है, और OTP आपके मोबाइल पर आता है। हर स्टेप आपको बताया जाता है।",
    ),
    angry: L(
      lang,
      "Maaf kijiye agar kuch bura laga ho 🙏 Aapka bharosa hamare liye sabse zaroori hai. Hum ek private online seva kendra hain, ITR official website par aapke OTP se hi file hota hai. Team ka ek member aapse khud baat karega.",
      "माफ़ कीजिए अगर कुछ बुरा लगा हो 🙏 आपका भरोसा हमारे लिए सबसे ज़रूरी है। हम एक प्राइवेट ऑनलाइन सेवा केंद्र हैं, ITR ऑफ़िशियल वेबसाइट पर आपके OTP से ही फ़ाइल होता है। टीम का एक सदस्य आपसे ख़ुद बात करेगा।",
    ),
    notice: L(
      lang,
      "Notice aaya hai to ghabraiye mat 🙏 Ye case thoda alag hota hai, isliye hamari team aapse khud baat karke dekhegi. Notice ki photo yahan bhej sakte hain.",
      "नोटिस आया है तो घबराइए मत 🙏 ये केस थोड़ा अलग होता है, इसलिए हमारी टीम आपसे ख़ुद बात करके देखेगी। नोटिस की फ़ोटो यहाँ भेज सकते हैं।",
    ),
    status: L(
      lang,
      "Pehle bhara hua ITR ho to apna *PAN ya acknowledgement number* yahan bhej dijiye, team status dekh kar batayegi 🙂",
      "पहले भरा हुआ ITR हो तो अपना *PAN या एक्नॉलेजमेंट नंबर* यहाँ भेज दीजिए, टीम स्टेटस देखकर बताएगी 🙂",
    ),
    late: L(
      lang,
      "Is saal ka ITR (late/belated) bharne ki *aakhri tareekh 31 December* hai ⏰ Iske baad mushkil badh jaati hai, isliye abhi bharwa lena hi samajhdaari hai. Late fee sarkar ka niyam hai: 5 lakh se kam income par ₹1,000 tak, hum pehle bata denge.",
      "इस साल का ITR (लेट/बिलेटेड) भरने की *आख़िरी तारीख़ 31 दिसंबर* है ⏰ इसके बाद मुश्किल बढ़ जाती है, इसलिए अभी भरवा लेना ही समझदारी है। लेट फ़ीस सरकार का नियम है: 5 लाख से कम आमदनी पर ₹1,000 तक, हम पहले बता देंगे।",
    ),
    old_years: L(
      lang,
      "Purane saal ka ITR bhi *updated return (ITR-U)* se bhar sakte hain 👍 Uski fees alag hoti hai, team aapka case dekh kar batayegi.",
      "पुराने साल का ITR भी *अपडेटेड रिटर्न (ITR-U)* से भर सकते हैं 👍 उसकी फ़ीस अलग होती है, टीम आपका केस देखकर बताएगी।",
    ),
    payment: L(
      lang,
      "Payment bilkul aasaan hai 😊 Link par UPI (PhonePe, GPay, Paytm), card ya net banking se kar sakte hain. Payment ki raseed bhi milti hai.",
      "पेमेंट बिल्कुल आसान है 😊 लिंक पर UPI (PhonePe, GPay, Paytm), कार्ड या नेट बैंकिंग से कर सकते हैं। पेमेंट की रसीद भी मिलती है।",
    ),
    process: L(
      lang,
      "Sab kuch *ghar baithe* online ho jata hai 🏠 Kahin aane ki zaroorat nahi.\n1️⃣ Aap details bhejte hain\n2️⃣ Hum ITR taiyaar karte hain\n3️⃣ Aapke mobile par OTP aata hai, verify\n4️⃣ Acknowledgement aapko WhatsApp par",
      "सब कुछ *घर बैठे* ऑनलाइन हो जाता है 🏠 कहीं आने की ज़रूरत नहीं।\n1️⃣ आप जानकारी भेजते हैं\n2️⃣ हम ITR तैयार करते हैं\n3️⃣ आपके मोबाइल पर OTP आता है, वेरिफ़ाई\n4️⃣ एक्नॉलेजमेंट आपको WhatsApp पर",
    ),
    no_income: L(
      lang,
      "Income kam ho ya bilkul na ho, tab bhi *NIL ITR* bharna faydemand hai 👍 Aage loan, credit card, visa aur sarkari yojanaon mein income ka saboot ban jata hai.",
      "आमदनी कम हो या बिल्कुल न हो, तब भी *NIL ITR* भरना फ़ायदेमंद है 👍 आगे लोन, क्रेडिट कार्ड, वीज़ा और सरकारी योजनाओं में आमदनी का सबूत बन जाता है।",
    ),
    need: L(
      lang,
      "ITR bharne ke kai fayde hain 😊\n• Kata hua TDS *refund* wapas milta hai\n• Loan aur credit card aasaani se milta hai\n• Visa aur sarkari kaam mein income ka saboot\n• Aage notice ka darr nahi",
      "ITR भरने के कई फ़ायदे हैं 😊\n• कटा हुआ TDS *रिफंड* वापस मिलता है\n• लोन और क्रेडिट कार्ड आसानी से मिलता है\n• वीज़ा और सरकारी काम में आमदनी का सबूत\n• आगे नोटिस का डर नहीं",
    ),
    who: L(
      lang,
      "Hum *DigiConnect Dukan* hain 🙏 Ek private online seva kendra, jahan ITR, PAN, GST jaise kaam ghar baithe hote hain. Hum sarkari vibhag nahi hain.",
      "हम *DigiConnect Dukan* हैं 🙏 एक प्राइवेट ऑनलाइन सेवा केंद्र, जहाँ ITR, PAN, GST जैसे काम घर बैठे होते हैं। हम सरकारी विभाग नहीं हैं।",
    ),
    pan_link: L(
      lang,
      "ITR ke liye PAN aur Aadhaar link hona zaroori hai. Link nahi hai to bhi tension nahi, team check karke bata degi 👍",
      "ITR के लिए PAN और आधार लिंक होना ज़रूरी है। लिंक नहीं है तो भी टेंशन नहीं, टीम चेक करके बता देगी 👍",
    ),
    human: L(
      lang,
      "Ji zaroor 😊 Hamari team aapko *thodi hi der mein call* karegi. Tab tak koi sawaal ho to yahin likh dijiye.",
      "जी ज़रूर 😊 हमारी टीम आपको *थोड़ी ही देर में कॉल* करेगी। तब तक कोई सवाल हो तो यहीं लिख दीजिए।",
    ),
  };
  return answers[id];
}

/** FAQ answers that need a person to follow up. */
const NEEDS_TEAM: FaqId[] = ["human", "angry", "notice", "status", "old_years"];

/** The question the chat is waiting on, asked again. */
function currentQuestion(state: ItrState, seed: string): ItrMessage[] {
  switch (state.step) {
    case "name":
      return [askName(state.lang)];
    case "income":
      return [askIncome(state.lang, {}, seed)];
    case "pan":
      return [askPan(state.lang, undefined)];
    default:
      return [];
  }
}

/* ── Decisions ─────────────────────────────────────────────────────────── */

function next(input: ItrInput, state: ItrState, patch: Partial<ItrState>): ItrState {
  return { ...state, ...patch, updatedAt: input.now.toISOString() };
}

function send(
  messages: ItrMessage[],
  nextState: ItrState,
  extra: { notify?: string | null; sendApplyLink?: boolean; force?: boolean } = {},
): ItrDecision {
  // Once is enough for the team, except when someone asks for a call.
  const notify = extra.notify && (extra.force || !nextState.notified) ? extra.notify : null;
  return {
    action: "send",
    messages,
    nextState: notify ? { ...nextState, notified: true } : nextState,
    notify,
    ...(extra.sendApplyLink ? { sendApplyLink: true } : {}),
  };
}

function start(input: ItrInput): ItrDecision {
  const iso = input.now.toISOString();
  const lang = langOf(input.text, undefined);
  const state: ItrState = { step: "name", retries: 0, lang, data: {}, startedAt: iso, updatedAt: iso };
  const messages = [welcome(lang, input.now)];
  // The very first message may already be a question: answer it first.
  const faq = itrFaq(input.text);
  if (faq && !NEEDS_TEAM.includes(faq)) messages.push(text(faqAnswer(faq, lang, input.now)));
  const name = parseCustomerName(input.profileName);
  if (name) {
    messages.push(
      buttons(L(lang, `Kya aapka naam *${name}* hai?`, `क्या आपका नाम *${name}* है?`), [
        { id: `itr_name_yes`, title: L(lang, "Haan, sahi hai", "हाँ, सही है") },
        { id: `itr_name_no`, title: L(lang, "Doosra naam", "दूसरा नाम") },
      ]),
    );
    return send(messages, { ...state, data: { name } }, faq && NEEDS_TEAM.includes(faq) ? { notify: `ITR: ${faq}` } : {});
  }
  messages.push(askName(lang));
  return send(messages, state, faq && NEEDS_TEAM.includes(faq) ? { notify: `ITR: ${faq}` } : {});
}

function retry(input: ItrInput, state: ItrState, nudge: string): ItrDecision {
  if (state.retries >= 2) {
    return send(
      [text(L(state.lang, "Koi baat nahi ji 🙏 Hamari team aapko call karke sab aaram se bhar degi.", "कोई बात नहीं जी 🙏 हमारी टीम आपको कॉल करके सब आराम से भर देगी।"))],
      next(input, state, { step: "stopped", retries: state.retries + 1 }),
      { notify: `ITR: ${state.step} par atak gaye` },
    );
  }
  return send([text(nudge), ...currentQuestion(state, input.text ?? "")], next(input, state, { retries: state.retries + 1 }));
}

const INCOME_BY_ID = Object.fromEntries(Object.entries(ITR_IDS.income).map(([k, v]) => [v, k as ItrIncome])) as Record<string, ItrIncome>;

function parseIncome(text: string | null, replyId: string | null): ItrIncome | null {
  if (replyId && INCOME_BY_ID[replyId]) return INCOME_BY_ID[replyId];
  const t = String(text ?? "");
  if (/(salary|naukri|naukari|job|service|sarkari|private\s*job|सैलरी|नौकरी|तनख्वाह)/i.test(t)) return "salary";
  if (/(business|bizness|dukaan|dukan|shop|vyapar|karobar|freelanc|बिज़नेस|बिजनेस|दुकान|व्यापार)/i.test(t)) return "business";
  if (/(pension|पेंशन)/i.test(t)) return "pension";
  if (/(kheti|kisan|farm|majdoori|mazdoori|labour|rent|kiraya|other|खेती|मज़दूरी|मजदूरी|किराया|अन्य)/i.test(t)) return "other";
  if (/(nahi|nhi|pata\s*nahi|none|kuch\s*nahi|no\s*income|student|housewife|नहीं|पता नहीं)/i.test(t)) return "none";
  return null;
}

function stepAnswer(input: ItrInput, state: ItrState): ItrDecision {
  const t = input.text;
  const seed = `${state.startedAt}${t ?? ""}`;
  switch (state.step) {
    case "name": {
      if (state.data.name && (input.replyId === "itr_name_yes" || RE_YES.test(String(t ?? "")))) {
        return send([askIncome(state.lang, state.data, seed)], next(input, state, { step: "income", retries: 0 }));
      }
      if (input.replyId === "itr_name_no" || (state.data.name && RE_NO.test(String(t ?? "")))) {
        return send([askName(state.lang)], next(input, state, { data: { ...state.data, name: undefined } }));
      }
      if (RE_NO_PAN.test(String(t ?? ""))) {
        // Said early, before we asked: remember it and still ask the name.
        const data = { ...state.data, hasPan: false };
        return send(
          [text(L(state.lang, "Koi baat nahi ji 🙂 PAN card bhi hum bana denge.\n\nPehle apna *poora naam* likh dijiye.", "कोई बात नहीं जी 🙂 पैन कार्ड भी हम बना देंगे।\n\nपहले अपना *पूरा नाम* लिख दीजिए।"))],
          next(input, state, { data, step: "name" }),
        );
      }
      const name = RE_NOT_A_NAME.test(String(t ?? "")) ? null : parseCustomerName(t);
      if (name && name.split(" ").length <= 5) {
        const data = { ...state.data, name };
        return send([askIncome(state.lang, data, seed)], next(input, state, { step: "income", retries: 0, data }));
      }
      return retry(input, state, L(state.lang, "Sirf naam likh dijiye ji, jaise *Ramesh Kumar* 🙂", "बस नाम लिख दीजिए जी, जैसे *रमेश कुमार* 🙂"));
    }
    case "income": {
      const income = parseIncome(t, input.replyId);
      if (!income) {
        return retry(input, state, L(state.lang, "Neeche *Chuniye* dabakar ek option chun lijiye 🙂", "नीचे *चुनिए* दबाकर एक विकल्प चुन लीजिए 🙂"));
      }
      const data = { ...state.data, income };
      return send([askPan(state.lang, income)], next(input, state, { step: "pan", retries: 0, data }));
    }
    case "pan": {
      const yes = input.replyId === ITR_IDS.panYes || RE_YES.test(String(t ?? "")) || /\b[A-Z]{5}\d{4}[A-Z]\b/i.test(String(t ?? ""));
      const no = input.replyId === ITR_IDS.panNo || RE_NO.test(String(t ?? ""));
      if (yes) {
        const data = { ...state.data, hasPan: true };
        return send([linkIntro(state.lang, data, input.now)], next(input, state, { step: "done", retries: 0, data }), {
          sendApplyLink: true,
        });
      }
      if (no) {
        const data = { ...state.data, hasPan: false };
        return send(
          [
            text(
              L(
                state.lang,
                "Koi baat nahi ji 😊 ITR ke liye pehle PAN card chahiye, aur PAN card bhi hum hi bana dete hain, ghar baithe.\nHamari team aapko call karke dono kaam samjha degi 📞",
                "कोई बात नहीं जी 😊 ITR के लिए पहले PAN कार्ड चाहिए, और PAN कार्ड भी हम ही बना देते हैं, घर बैठे।\nहमारी टीम आपको कॉल करके दोनों काम समझा देगी 📞",
              ),
            ),
          ],
          next(input, state, { step: "stopped", retries: 0, data }),
          { notify: "ITR: PAN card nahi hai, PAN + ITR dono" },
        );
      }
      return retry(input, state, L(state.lang, "Bas *Haan* ya *Nahi* bata dijiye 🙂", "बस *हाँ* या *नहीं* बता दीजिए 🙂"));
    }
    default:
      return { action: "none", reason: "not_in_chat" };
  }
}

export function decideItrReply(input: ItrInput): ItrDecision {
  if (input.optedOut) return { action: "none", reason: "opted_out" };
  if (input.staffRepliedRecently) return { action: "none", reason: "staff_active" };

  const state = input.state;
  const active = Boolean(state && ACTIVE.includes(state.step));
  const t = String(input.text ?? "");
  const fromItrAd = (!!input.adId && ITR_AD_IDS.has(input.adId)) || (!!input.adText && RE_TRIGGER.test(input.adText));
  const trigger = isItrTrigger(input.text, input.replyId) || (!active && fromItrAd);

  if (!active) {
    if (input.otherFlowActive && !isItrTrigger(input.text, input.replyId)) return { action: "none", reason: "other_flow" };
    // A finished chat still gets its questions answered, in the same voice.
    const finished = Boolean(state && (state.step === "done" || state.step === "stopped"));
    // The "Call karwa do" button under the link arrives as a button reply, not text,
    // and the team must hear of every such request.
    if (state && finished && input.replyId === ITR_IDS.call) {
      return send([text(faqAnswer("human", state.lang, input.now))], next(input, state, {}), { notify: "ITR: call chahiye", force: true });
    }
    if (state && finished && input.type === "text") {
      const faq = itrFaq(t);
      const recent = input.now.getTime() - Date.parse(state.updatedAt || "") < 7 * 24 * 60 * 60 * 1000;
      if (faq && recent) {
        const lang = langOf(t, state.lang);
        const team = NEEDS_TEAM.includes(faq);
        return send([text(faqAnswer(faq, lang, input.now))], next(input, state, { lang }), team ? { notify: `ITR: ${faq}`, force: faq === "human" } : {});
      }
      if ((RE_GREETING.test(t) || RE_AD_GREETING.test(t)) && recent) {
        const name = state.data.name ? ` ${state.data.name.split(" ")[0]} ji` : "";
        const pay = offerLive(input.now) ? ` *₹${ITR_OFFER.price}*` : "";
        const body = state.step === "done"
          ? L(state.lang, `Ji${name} 😊 Aapka ITR link upar bheja hai, usme details bharkar${pay} pay kar dijiye.\n\nKoi sawaal ho to yahin likh dijiye, ya *call* likhiye, team call kar legi 📞`, `जी${name} 😊 आपका ITR लिंक ऊपर भेजा है, उसमें जानकारी भरकर${pay} पे कर दीजिए।\n\nकोई सवाल हो तो यहीं लिखिए, या *कॉल* लिखिए, टीम कॉल कर लेगी 📞`)
          : L(state.lang, `Ji${name} 😊 Hamari team aapko jaldi yahin reply karegi. Tab tak koi sawaal ho to likh dijiye.`, `जी${name} 😊 हमारी टीम आपको जल्दी यहीं जवाब देगी। तब तक कोई सवाल हो तो लिख दीजिए।`);
        return send([text(body)], next(input, state, {}));
      }
      if (RE_THANKS.test(t) && recent) {
        return send(
          [text(L(state.lang, "Aapka bhi bahut shukriya ji 🙏 Koi bhi sawaal ho to yahin likh dijiye, hum hain na 😊", "आपका भी बहुत शुक्रिया जी 🙏 कोई भी सवाल हो तो यहीं लिख दीजिए, हम हैं ना 😊"))],
          next(input, state, {}),
        );
      }
    }
    if (trigger && (!state || state.step !== "done" || isItrTrigger(input.text, input.replyId))) return start(input);
    return { action: "none", reason: "not_in_chat" };
  }

  const s = state as ItrState;
  const lang = langOf(t, s.lang);
  const st: ItrState = { ...s, lang };

  if (RE_EXIT.test(t)) return { action: "none", reason: "exit_to_menu" };

  // Voice notes, photos, files: say why, kindly, and ask again.
  if (input.type !== "text" && input.type !== "interactive" && input.type !== "button") {
    const why =
      input.type === "audio" || input.type === "voice"
        ? L(lang, "🎤 Maaf kijiye, abhi voice message sun nahi pa rahe. Bas *likh kar* bhej dijiye 🙏", "🎤 माफ़ कीजिए, अभी वॉइस मैसेज सुन नहीं पा रहे। बस *लिखकर* भेज दीजिए 🙏")
        : input.type === "image" || input.type === "document"
          ? L(lang, "📷 Photo mil gayi, shukriya! Team ise dekh legi 👍", "📷 फ़ोटो मिल गई, शुक्रिया! टीम इसे देख लेगी 👍")
          : L(lang, "Bas *likh kar* jawab de dijiye 🙂", "बस *लिखकर* जवाब दे दीजिए 🙂");
    return send([text(why), ...currentQuestion(st, t)], next(input, st, {}));
  }

  // The ad's ready-made "Hello" or a plain "hi" again: just carry on.
  if (RE_AD_GREETING.test(t) || RE_GREETING.test(t)) {
    return send(
      [text(L(lang, "Ji, boliye 😊", "जी, बोलिए 😊")), ...currentQuestion(st, t)],
      next(input, st, {}),
    );
  }

  if (input.replyId === ITR_IDS.call) {
    return send([text(faqAnswer("human", lang, input.now))], next(input, st, { step: "stopped" }), { notify: "ITR: call chahiye", force: true });
  }

  // A question on the way: answer it, then the open question again.
  // A name or a button tap is an answer, never a question.
  if (!input.replyId) {
    const faq = itrFaq(t);
    if (faq) {
      const answer = text(faqAnswer(faq, lang, input.now));
      if (faq === "human" || faq === "angry") {
        return send([answer], next(input, st, { step: "stopped" }), { notify: `ITR: ${faq}` });
      }
      const nextState = next(input, st, {});
      return send([answer, ...currentQuestion(st, t)], nextState, NEEDS_TEAM.includes(faq) ? { notify: `ITR: ${faq}` } : {});
    }
    if (RE_THANKS.test(t)) {
      return send([text(L(lang, "Ji 😊", "जी 😊")), ...currentQuestion(st, t)], next(input, st, {}));
    }
    // An unknown question: honest, warm, and the team hears of it.
    if (/\?|kya\s|kaise|kyu|kab\s|kahan|क्या|कैसे|क्यों|कब|कहाँ/i.test(t) && t.split(/\s+/).length >= 3) {
      return send(
        [
          text(L(lang, "Achha sawaal hai 🙂 Iska sahi jawab hamari team aapko call par degi.", "अच्छा सवाल है 🙂 इसका सही जवाब हमारी टीम आपको कॉल पर देगी।")),
          ...currentQuestion(st, t),
        ],
        next(input, st, {}),
        { notify: `ITR sawaal: ${t.slice(0, 120)}` },
      );
    }
  }

  return stepAnswer(input, st);
}

/* ── AI conversation ───────────────────────────────────────────────────────
   Free text the rules don't read cleanly (questions, feelings, a name inside
   a sentence, any language) goes to the AI, which talks like the owner and
   reads out the name, income and PAN answers. The steps, buttons and the
   apply link stay here, decided by code. */

const ITR_INCOMES: ItrIncome[] = ["salary", "business", "pension", "other", "none"];

export type ItrAiTurn = {
  reply: string;
  name: string | null;
  income: ItrIncome | null;
  hasPan: boolean | null;
  wantsCall: boolean;
  needsTeam: boolean;
  teamNote: string | null;
  otherService: boolean;
  notInterested: boolean;
  hindiScript: boolean;
};

export const ITR_AI_SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string", description: "The WhatsApp reply to send, in the customer's language." },
    name: { type: "string", nullable: true, description: "Customer's full name if they gave it in this message, else null." },
    income: { type: "string", nullable: true, enum: ITR_INCOMES },
    hasPan: { type: "boolean", nullable: true },
    wantsCall: { type: "boolean" },
    needsTeam: { type: "boolean" },
    teamNote: { type: "string", nullable: true },
    otherService: { type: "boolean" },
    notInterested: { type: "boolean" },
    hindiScript: { type: "boolean" },
  },
  required: ["reply", "name", "income", "hasPan", "wantsCall", "needsTeam", "teamNote", "otherService", "notInterested", "hindiScript"],
} as const;

/** Read the AI's JSON, trusting nothing in it. Null when it is unusable. */
export function readItrAiTurn(raw: unknown): ItrAiTurn | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const reply = typeof r.reply === "string" ? r.reply.trim().slice(0, 900) : "";
  if (!reply) return null;
  // A reply must never carry a link or ask for secrets: the link comes from us.
  if (/https?:\/\/|www\.|\bo\.?t\.?p\b.{0,30}(bhej|send|share|batao|bataiye|likh)/i.test(reply)) return null;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const income = ITR_INCOMES.includes(r.income as ItrIncome) ? (r.income as ItrIncome) : null;
  return {
    reply,
    name: str(r.name),
    income,
    hasPan: typeof r.hasPan === "boolean" ? r.hasPan : null,
    wantsCall: r.wantsCall === true,
    needsTeam: r.needsTeam === true,
    teamNote: str(r.teamNote)?.slice(0, 160) ?? null,
    otherService: r.otherService === true,
    notInterested: r.notInterested === true,
    hindiScript: r.hindiScript === true,
  };
}

/** What the AI must know and how it must sound. */
export function itrAiSystemPrompt(state: ItrState | null, now: Date): string {
  const live = offerLive(now);
  const step = state?.step ?? "name";
  const waiting =
    step === "name" ? "the customer's full name" : step === "income" ? "where their income comes from" : step === "pan" ? "whether they have a PAN card" : "nothing (the apply link was already sent or the team has the chat)";
  const known = state?.data ?? {};
  return [
    "You are the owner of *DigiConnect Dukan* (rnos.in), a private online seva kendra in India (not a government office) that does ITR, PAN, GST and other online work from home. You are chatting on WhatsApp with a customer who came from our ITR ad.",
    "",
    "HOW YOU TALK",
    "- Like a real, warm small-business owner, first person (\"main\", \"hum\"). Natural, human, never robotic or scripted. Show feeling: happy when they're happy, light friendly humour when they joke, calm and sorry when they're upset or angry, serious and careful for tax, money and legal worries.",
    "- Always reply in the customer's own language and script (Hindi, Hinglish, English, Marathi, Bengali, Gujarati, Punjabi, Tamil, Telugu, Urdu... whatever they write). If they mix, mix the same way.",
    "- WhatsApp style: short. 1 to 4 short lines, at most about 350 characters. *bold* for key words. 1 or 2 emojis at most. No long lists unless they ask for documents or steps.",
    "- Answer exactly what they asked first. Respectful: \"ji\", \"aap\". Never argue, never rude, never pushy.",
    "- If asked whether they are talking to a bot/AI, be honest: you are DigiConnect Dukan's digital assistant, and the team is right here if they want a person.",
    "",
    "FACTS (never invent anything beyond these)",
    live
      ? `- Offer: simple ITR (salary, pension, interest, small business, NIL return) for *₹${ITR_OFFER.price}* only, till 31 December 2026. No hidden charge. Government tax or late fee, if any, is separate and told in advance.`
      : "- The ₹75 offer has ended. Fees depend on the case; the team tells them clearly first.",
    "- Late/belated ITR for this year can be filed till 31 December. Late fee is a government rule: up to ₹1,000 if income is under ₹5 lakh.",
    "- Old years: updated return (ITR-U); fees differ, the team checks and tells. Notices, scrutiny, capital gains, big business with books: the team handles, price after checking.",
    "- Documents: PAN, Aadhaar with linked mobile (OTP comes), bank account no. + IFSC, Form 16 or salary slip if salaried. PAN and Aadhaar must be linked.",
    "- Process, all from home: we send a personal link, they fill details and pay; we prepare the ITR; an OTP on their mobile verifies it; acknowledgement comes on WhatsApp. Usually 24 to 48 hours after details.",
    "- Payment on the link: UPI (PhonePe, GPay, Paytm), card or net banking, with receipt.",
    "- Refund comes from the Income Tax department straight to their bank, usually a few weeks after verification. Never promise an amount or a date.",
    "- No PAN card? We make PAN too, from home; the team will call.",
    "- We also do PAN, GST, Aadhaar-related, driving licence, passport and other online services.",
    "",
    "RULES",
    "- Never ask for OTP, passwords, full Aadhaar or bank details in the chat; those go only in our secure link. Never write any link or URL yourself.",
    "- Never promise refunds, approvals or anything you're not sure of. If you don't know, say the team will confirm, and set needsTeam.",
    "- Do NOT ask for the name, income or PAN yourself: right after your reply the system sends that question with buttons. Your reply should flow into it naturally (you may end with something like \"bas ek chhoti si baat\").",
    "- When we are waiting for nothing, no question follows your reply: make it complete on its own and never end it with \"bas ek chhoti si baat\" or any line that promises a next question.",
    "",
    "THE CHAT",
    `- We are waiting for: ${waiting}.`,
    `- Already known: name=${known.name ?? "?"}, income=${known.income ?? "?"}, hasPan=${known.hasPan ?? "?"}.`,
    "",
    "FILL THE JSON",
    "- reply: your message.",
    "- name: only if this message clearly gives the customer's own full name (not a shop or centre name), cleaned and capitalised; else null.",
    "- income: salary / business (shop, trade, freelance) / pension / other (farming, labour, rent, other) / none (no income, student, housewife); only if this message says it; else null.",
    "- hasPan: true/false only if this message says whether they have a PAN card; else null.",
    "- wantsCall: they ask for a call or to talk to a person.",
    "- needsTeam: the team must look at it (old year, notice, complaint, complex case, something you can't answer). teamNote: a few words on why, in Hinglish.",
    "- otherService: they want a different service, not ITR (then just reply warmly that we do it and the menu follows).",
    "- notInterested: they clearly say they don't want it / stop.",
    "- hindiScript: true if the customer writes in Devanagari Hindi.",
  ].join("\n");
}

/**
 * Should this message go to the AI? Free text in an ITR chat, unless the
 * rules already read it as a clean short answer that moves the chat on.
 */
export function shouldAskItrAi(input: ItrInput, decision: ItrDecision): boolean {
  const state = input.state;
  const t = String(input.text ?? "").trim();
  if (!state || input.optedOut || input.staffRepliedRecently) return false;
  if (input.type !== "text" || input.replyId || !t) return false;
  if (RE_EXIT.test(t) || RE_AD_GREETING.test(t) || RE_GREETING.test(t) || RE_THANKS.test(t) || RE_YES.test(t)) return false;
  const active = ACTIVE.includes(state.step);
  if (!active) {
    if (input.otherFlowActive) return false;
    const recent = input.now.getTime() - Date.parse(state.updatedAt || "") < 7 * 24 * 60 * 60 * 1000;
    // After the link, or once the team has the chat, the rules only know ITR
    // answers; the AI also sees a PAN or voter ID question for what it is.
    return recent;
  }
  if (decision.action === "send") {
    const moved = decision.nextState.step !== state.step || Boolean(decision.sendApplyLink);
    if (moved && t.split(/\s+/).length <= 5 && !/\?/.test(t)) return false;
  }
  return true;
}

/** Turn the AI's reading into the next step, the messages and the state. */
export function applyItrAiTurn(input: ItrInput, ai: ItrAiTurn): ItrDecision {
  const state = input.state as ItrState;
  const lang: ItrLang = ai.hindiScript ? "hi" : /[\u0900-\u097F]/.test(String(input.text ?? "")) ? "hi" : state.lang;
  const st: ItrState = { ...state, lang };
  const reply = text(ai.reply);
  const active = ACTIVE.includes(state.step);

  if (ai.otherService && !ai.wantsCall) return { action: "none", reason: "other_service" };

  const teamNote = ai.needsTeam ? `ITR: ${ai.teamNote ?? "team dekhe"}` : null;
  if (ai.wantsCall) {
    return send([reply], next(input, st, active ? { step: "stopped" } : {}), { notify: "ITR: call chahiye", force: true });
  }
  if (ai.notInterested) {
    return send([reply], next(input, st, active ? { step: "stopped" } : {}));
  }
  if (!active) return send([reply], next(input, st, {}), teamNote ? { notify: teamNote } : {});

  const data = { ...st.data };
  const name = ai.name && !RE_NOT_A_NAME.test(ai.name) ? parseCustomerName(ai.name) : null;
  if (name && (!data.name || st.step === "name")) data.name = name;
  if (ai.income) data.income = ai.income;
  if (ai.hasPan !== null) data.hasPan = ai.hasPan;

  const seed = `${st.startedAt}${input.text ?? ""}`;
  const extra = teamNote ? { notify: teamNote } : {};
  if (!data.name) return send([reply, askName(lang)], next(input, st, { step: "name", data }), extra);
  if (!data.income) return send([reply, askIncome(lang, data, seed)], next(input, st, { step: "income", retries: 0, data }), extra);
  if (data.hasPan === undefined) return send([reply, askPan(lang, data.income)], next(input, st, { step: "pan", retries: 0, data }), extra);
  if (data.hasPan) {
    return send([reply, linkIntro(lang, data, input.now)], next(input, st, { step: "done", retries: 0, data }), { ...extra, sendApplyLink: true });
  }
  return send([reply], next(input, st, { step: "stopped", retries: 0, data }), { notify: teamNote ?? "ITR: PAN card nahi hai, PAN + ITR dono" });
}
