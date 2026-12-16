/**
 * CM KAMAL Yojana (Uttar Pradesh) — the facts the landing page prints.
 *
 * Every figure here was read on a published source on 16 December 2026 and
 * the sources are listed at the bottom of this file and on the page itself.
 * The official portal (cmkamal.up.gov.in) answers only from inside India, so
 * its own notice was read through an aggregator's capture of it; the page
 * tells readers to confirm everything there.
 *
 * Where the reports disagree — when the first instalment lands, what unlocks
 * the second one — the page says the final rule is the government's and does
 * not pick a side. No date or amount is invented to fill a gap.
 *
 * DigiConnect Dukan is a private assistance service. The scheme's own form is
 * free; the fee on this page is for the help. Nothing here may say or imply a
 * government relationship or a guaranteed approval.
 */

export const CM_KAMAL_SLUG = "cm-kamal-yojana";
export const CM_KAMAL_PATH = `/services/${CM_KAMAL_SLUG}`;
export const CM_KAMAL_SITE_URL = "https://www.rnos.in";

/** Used only when the service row cannot be read. The row is the source. */
export const CM_KAMAL_FALLBACK_PRICE = 199;

export const CM_KAMAL_SUPPORT_PHONE = "+917007595931";
export const CM_KAMAL_WHATSAPP_NUMBER = "917007595931";

export const CM_KAMAL_OFFICIAL_PORTAL = "https://cmkamal.up.gov.in/";

export const CM_KAMAL_FULL_NAME_HI = "मुख्यमंत्री कर्मशील आत्मनिर्भर महिला लाभ योजना";
export const CM_KAMAL_FULL_NAME_EN = "Mukhyamantri Karmasheel Atmanirbhar Mahila Labh Yojana";

/** When the facts on this page were last checked against their sources. */
export const CM_KAMAL_CHECKED_ON = "16 दिसंबर 2026";

export const CM_KAMAL_SEO_TITLE =
  "CM KAMAL Yojana UP 2026: ₹20,000 सहायता, पात्रता, आवेदन | मुख्यमंत्री कमल योजना";

export const CM_KAMAL_SEO_DESCRIPTION =
  "CM KAMAL Yojana (मुख्यमंत्री कर्मशील आत्मनिर्भर महिला लाभ योजना) UP की पूरी जानकारी — ₹10,000 की दो किस्तें, ₹10 लाख तक ब्याज-मुक्त लोन, पात्रता, ज़रूरी जानकारी और cmkamal.up.gov.in पर आवेदन का तरीक़ा। फ़ॉर्म भरने में मदद DigiConnect Dukan से।";

export const CM_KAMAL_KEYWORDS = [
  "CM Kamal Yojana",
  "CM KAMAL Yojana UP",
  "CM Kamal Yojana apply online",
  "CM Kamal Yojana registration",
  "CM Kamal Yojana eligibility",
  "CM Kamal Yojana form",
  "cmkamal.up.gov.in",
  "Kamal Yojana 20000",
  "Mukhyamantri Karmasheel Atmanirbhar Mahila Labh Yojana",
  "मुख्यमंत्री कमल योजना",
  "सीएम कमल योजना",
  "कमल योजना आवेदन",
  "कमल योजना पात्रता",
  "कमल योजना ऑनलाइन फॉर्म",
  "UP mahila yojana 2026",
  "UP women scheme 20000",
];

/** The three headline facts. */
export const KAMAL_HEADLINE_FIGURES = [
  { value: 20000, prefix: "₹", label: "कुल सहायता", note: "₹10,000 की दो किस्तों में" },
  { value: 10, prefix: "₹", suffix: " लाख", label: "तक ब्याज-मुक्त लोन", note: "बिना गारंटी, दो चरणों में" },
  { value: 3, suffix: " करोड़", label: "महिलाओं का लक्ष्य", note: "सरकार की घोषणा के अनुसार" },
] as const;

export type KamalBenefit = { title: string; body: string; tone: "cash" | "loan" | "skill" };

export const KAMAL_BENEFITS: KamalBenefit[] = [
  {
    tone: "cash",
    title: "पहली किस्त: ₹10,000",
    body: "आवेदन स्वीकृत होने के बाद सीधे महिला के बैंक खाते में (DBT)। पहली किस्त कब आएगी, इस पर ख़बरों में अलग-अलग तारीख़ें हैं — आख़िरी तारीख़ सरकार की घोषणा से ही मानें।",
  },
  {
    tone: "cash",
    title: "दूसरी किस्त: ₹10,000",
    body: "रिपोर्टों के अनुसार यह किस्त कौशल प्रशिक्षण, व्यवसाय योजना या बैंक लोन स्वीकृत होने से जुड़ी है। अंतिम शर्त सरकारी दिशानिर्देश तय करेंगे।",
  },
  {
    tone: "loan",
    title: "₹10 लाख तक ब्याज-मुक्त लोन",
    body: "नया काम शुरू करने या बढ़ाने के लिए बैंक से बिना गारंटी (collateral-free) लोन — पहले चरण में ₹5 लाख तक, दूसरे चरण में शर्तों के साथ ₹10 लाख तक। लोन की मंज़ूरी बैंक के नियमों पर है।",
  },
  {
    tone: "skill",
    title: "प्रशिक्षण और बाज़ार से जुड़ाव",
    body: "व्यवसाय और पैसे के सही इस्तेमाल का प्रशिक्षण, और बाज़ार से जोड़ने में मदद — ताकि सहायता का पैसा कमाई का ज़रिया बने।",
  },
];

export const KAMAL_ELIGIBLE: string[] = [
  "उत्तर प्रदेश की निवासी महिला, जिसका नाम UP की मतदाता सूची में हो",
  "आयु 18 से 60 वर्ष — उम्र 1 जनवरी 2027 के आधार पर गिनी जाएगी",
  "एक परिवार से सिर्फ़ एक महिला (जैसे सास-बहू या माँ-बेटी में से एक)",
  "स्वयं सहायता समूह (SHG) की सदस्य, विधवा/निराश्रित पेंशन पाने वाली, BC सखी, विद्युत सखी जैसी महिलाओं को योजना में शामिल बताया गया है",
];

export const KAMAL_NOT_ELIGIBLE: string[] = [
  "महिला या उसके पति आयकर (income tax) देते हों",
  "नियमित सरकारी नौकरी — आवेदन फ़ॉर्म की घोषणा में परिवार में सरकारी सेवा न होने की शर्त भी है",
  "महिला या उसके पति निर्वाचित जनप्रतिनिधि हों (फ़ॉर्म के अनुसार ग्राम पंचायत सदस्य को छूट)",
  "परिवार की किसी दूसरी महिला का आवेदन पहले से हो",
];

/** What the official online form asks for. It has no document upload step. */
export const KAMAL_FORM_NEEDS: { title: string; body: string }[] = [
  { title: "आधार नंबर", body: "12 अंकों का आधार, और आधार से जुड़ा मोबाइल — उसी पर OTP आएगा।" },
  { title: "वोटर ID (EPIC) नंबर", body: "मतदाता पहचान पत्र का नंबर, या नाम जुड़वाने का Form-6 का संदर्भ नंबर।" },
  { title: "पता", body: "ग्रामीण या शहरी क्षेत्र, ज़िला, तहसील, ब्लॉक और ग्राम पंचायत / वार्ड।" },
  { title: "व्यक्तिगत जानकारी", body: "वैवाहिक स्थिति, वर्ग (category), अभी का काम और कौन सा काम करना चाहती हैं।" },
  { title: "दूसरा मोबाइल नंबर", body: "अंतिम सत्यापन के लिए एक और चालू नंबर, अगर माँगा जाए।" },
  { title: "बैंक खाता", body: "किस्त DBT से खाते में आती है, इसलिए चालू खाता रखें। बैंक विवरण की अंतिम शर्त सरकारी निर्देश के अनुसार।" },
];

export const KAMAL_OFFICIAL_STEPS: { title: string; body: string }[] = [
  {
    title: "आधिकारिक पोर्टल खोलें",
    body: "cmkamal.up.gov.in पर जाएँ। पोर्टल के नोटिस के अनुसार पंजीकरण 15 दिसंबर 2026, सुबह 11:30 बजे से शुरू हुआ।",
  },
  {
    title: "आधार से सत्यापन",
    body: "आधार नंबर डालें, सहमति दें और आधार से जुड़े मोबाइल पर आया OTP भरें।",
  },
  {
    title: "विवरण भरें",
    body: "वोटर ID, पता, वैवाहिक स्थिति, वर्ग और काम की जानकारी भरें।",
  },
  {
    title: "घोषणाएँ और जमा",
    body: "सभी घोषणाएँ ध्यान से पढ़कर स्वीकार करें, मोबाइल OTP से पुष्टि करें और आवेदन संख्या/रसीद सँभाल कर रखें।",
  },
];

export const KAMAL_VERIFICATION =
  "आवेदन की जाँच ज़िला स्तर पर होती है — खंड विकास अधिकारी (BDO) और उप-ज़िलाधिकारी (SDM) स्तर से होकर ज़िला समिति जाँचती है और ज़िलाधिकारी (DM) मंज़ूरी देते हैं।";

/** Where else a woman can get the form filled, per the reports. */
export const KAMAL_OFFLINE_CENTRES = ["ग्राम सचिवालय", "जन सेवा केंद्र (CSC)", "नगर निकाय केंद्र"];

/** What this shop does for the fee. */
export const KAMAL_WHAT_WE_DO: { title: string; body: string }[] = [
  {
    title: "पहले पात्रता की बात",
    body: "फ़ॉर्म भरने से पहले हम देखते हैं कि उम्र, वोटर लिस्ट और परिवार की शर्तें पूरी होती हैं या नहीं — ताकि बेकार आवेदन न हो।",
  },
  {
    title: "फ़ॉर्म सही-सही भरना",
    body: "आधार और वोटर ID के नाम का मिलान, सही ब्लॉक-पंचायत, और घोषणाएँ पढ़कर सुनाना — ज़्यादातर गड़बड़ियाँ यहीं होती हैं।",
  },
  {
    title: "OTP आपके फ़ोन पर, आपकी मर्ज़ी से",
    body: "OTP सिर्फ़ आपके मोबाइल पर आता है। हम उसे आपकी अनुमति से, आपके सामने या फ़ोन पर ही इस्तेमाल करते हैं।",
  },
  {
    title: "रसीद और हर अपडेट WhatsApp पर",
    body: "आवेदन संख्या/रसीद आपको भेजते हैं और आगे की जानकारी WhatsApp पर देते रहते हैं।",
  },
];

/** The order this site's own apply flow runs in (see the service's migrations). */
export const KAMAL_OUR_STEPS: string[] = [
  "नाम, मोबाइल, पिनकोड और माता का नाम भरें",
  "आधार / पासबुक की फ़ोटो डालें (ज़रूरी नहीं)",
  "सहायता शुल्क ऑनलाइन चुकाएँ",
  "हमारी टीम कॉल करके बाक़ी जानकारी लेती है और आधिकारिक पोर्टल पर आवेदन कराती है",
];

export const KAMAL_COMMON_MISTAKES: string[] = [
  "आधार और वोटर ID में नाम या जन्मतिथि अलग होना (फ़ॉर्म में आधार वाला नाम सही माना जाता है)",
  "आधार से जुड़ा मोबाइल बंद होना — OTP नहीं आता",
  "एक ही परिवार से दो महिलाओं का आवेदन",
  "ग़लत ब्लॉक या ग्राम पंचायत चुन लेना",
  "बिना पढ़े घोषणाएँ स्वीकार करना — ग़लत घोषणा पर आवेदन रद्द हो सकता है",
  "किसी नक़ली वेबसाइट पर फ़ॉर्म भरना या पंजीकरण के नाम पर पैसे देना",
];

export type KamalFaq = { question: string; answer: string };

export const KAMAL_FAQS: KamalFaq[] = [
  {
    question: "CM KAMAL योजना क्या है?",
    answer:
      "मुख्यमंत्री कर्मशील आत्मनिर्भर महिला लाभ योजना (CM KAMAL) उत्तर प्रदेश सरकार की महिलाओं के स्वरोज़गार की योजना है। मुख्यमंत्री योगी आदित्यनाथ ने 11 दिसंबर 2026 को विधानसभा में इसकी घोषणा की। इसमें ₹10,000 की दो किस्तों में कुल ₹20,000 की सहायता, प्रशिक्षण और ₹10 लाख तक ब्याज-मुक्त बैंक लोन की बात कही गई है।",
  },
  {
    question: "कमल योजना में कितना पैसा मिलेगा?",
    answer:
      "घोषणा के अनुसार कुल ₹20,000 — ₹10,000 की दो किस्तों में, सीधे बैंक खाते में। इसके अलावा काम शुरू करने के लिए ₹10 लाख तक का ब्याज-मुक्त लोन बैंक से मिल सकता है, जो बैंक के नियमों पर निर्भर है।",
  },
  {
    question: "कमल योजना के लिए कौन आवेदन कर सकता है?",
    answer:
      "उत्तर प्रदेश की वह महिला जिसका नाम UP की मतदाता सूची में है और जिसकी उम्र 1 जनवरी 2027 को 18 से 60 वर्ष के बीच है। एक परिवार से एक ही महिला आवेदन कर सकती है। जो महिला या उसका पति आयकर देते हैं, नियमित सरकारी कर्मचारी हैं या निर्वाचित जनप्रतिनिधि हैं, वे पात्र नहीं हैं।",
  },
  {
    question: "CM KAMAL योजना का ऑनलाइन आवेदन कहाँ होता है?",
    answer:
      "आधिकारिक वेबसाइट cmkamal.up.gov.in है। पोर्टल के नोटिस के अनुसार पंजीकरण 15 दिसंबर 2026 को सुबह 11:30 बजे शुरू हुआ। आधार OTP से सत्यापन होता है। ग्राम सचिवालय, जन सेवा केंद्र और नगर निकाय केंद्रों पर भी फ़ॉर्म भरवाया जा सकता है।",
  },
  {
    question: "आवेदन के लिए कौन से दस्तावेज़ चाहिए?",
    answer:
      "ऑनलाइन फ़ॉर्म में दस्तावेज़ अपलोड नहीं माँगे गए हैं। आधार नंबर और उससे जुड़ा मोबाइल (OTP के लिए), वोटर ID (EPIC) नंबर या Form-6 का संदर्भ नंबर, पता और काम की जानकारी चाहिए। किस्त बैंक खाते में आती है, इसलिए चालू बैंक खाता रखें।",
  },
  {
    question: "क्या सरकारी फ़ॉर्म भरने का कोई शुल्क है?",
    answer:
      "नहीं। सरकारी पोर्टल पर आवेदन मुफ़्त है और पंजीकरण के नाम पर किसी को पैसे न दें। DigiConnect Dukan का शुल्क सिर्फ़ फ़ॉर्म भरने, जानकारी जाँचने और आगे की मदद का है — अगर आप ख़ुद भर सकती हैं तो सीधे आधिकारिक पोर्टल पर भरें।",
  },
  {
    question: "क्या DigiConnect Dukan सरकारी वेबसाइट या एजेंसी है?",
    answer:
      "नहीं। DigiConnect Dukan (RNOS India Pvt Ltd) एक निजी डिजिटल सहायता सेवा है। पात्रता, मंज़ूरी और भुगतान का फ़ैसला सिर्फ़ उत्तर प्रदेश सरकार करती है। हम मंज़ूरी की गारंटी नहीं देते।",
  },
  {
    question: "पहली किस्त कब आएगी?",
    answer:
      "अलग-अलग ख़बरों में अलग तारीख़ें बताई गई हैं। सही तारीख़ के लिए सरकार की आधिकारिक घोषणा और cmkamal.up.gov.in देखें। हमसे आवेदन कराने पर नई जानकारी हम WhatsApp पर भेजते रहेंगे।",
  },
  {
    question: "आधार और वोटर ID में नाम अलग है तो क्या करें?",
    answer:
      "फ़ॉर्म की घोषणा के अनुसार ऐसे में आधार वाला नाम सही माना जाता है और यह घोषणा करनी होती है। बड़ा अंतर हो तो पहले वोटर ID ठीक कराना बेहतर है — हम आपकी स्थिति देखकर बता देंगे।",
  },
];

export const KAMAL_SOURCES: { label: string; url: string }[] = [
  { label: "आधिकारिक पोर्टल — cmkamal.up.gov.in", url: CM_KAMAL_OFFICIAL_PORTAL },
  {
    label: "Indian Masterminds — योजना का पूरा नाम, रकम, पात्रता (12 दिसंबर 2026)",
    url: "https://indianmasterminds.com/news/cm-kamal-yojana-up-women-financial-assistance-257577/",
  },
  {
    label: "GKToday — किस्तें, लोन, पात्रता और अपात्रता",
    url: "https://www.gktoday.in/uttar-pradesh-announces-cm-kamal-yojana-for-women/",
  },
  {
    label: "Navbharat Live — एक परिवार से एक महिला, आवेदन का तरीक़ा",
    url: "https://navbharatlive.com/uttar-pradesh/cm-kamal-yojana-one-woman-per-family-eligibility-application-process-kns18",
  },
  {
    label: "Oneindia — पहली किस्त और ब्याज-मुक्त लोन",
    url: "https://www.oneindia.com/lucknow/up-cm-yogi-announces-10-000-for-women-interest-free-loans-up-to-10-lakh-under-new-scheme-8285985.html",
  },
];

export const KAMAL_RELATED: { href: string; title: string; body: string }[] = [
  { href: "/services/cm-yuva-loan", title: "CM YUVA लोन", body: "UP के युवाओं के व्यवसाय लोन की फ़ाइल, प्रोजेक्ट रिपोर्ट और आवेदन।" },
  { href: "/services/labour-card", title: "UP लेबर कार्ड", body: "पंजीकरण, नवीनीकरण और बोर्ड की योजनाओं की पूरी गाइड।" },
  { href: "/services", title: "सभी सेवाएं", body: "सरकारी योजनाएं, कार्ड, टैक्स और बीमा — एक जगह।" },
];
