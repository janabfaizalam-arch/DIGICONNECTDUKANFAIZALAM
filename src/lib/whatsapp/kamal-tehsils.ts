/**
 * Tehsils of each Uttar Pradesh district, so the Kamal Yojana bot can offer
 * the whole district's list instead of the one or two that India Post gives
 * for a PIN code. Every district has at most 9, so they fit a WhatsApp list
 * with an "other" row. The list always has "other", so a missing or renamed
 * tehsil is never a dead end.
 */

const UP_TEHSILS: Record<string, string[]> = {
  agra: ["Agra Sadar", "Etmadpur", "Kiraoli", "Kheragarh", "Fatehabad", "Bah"],
  aligarh: ["Koil", "Atrauli", "Khair", "Gabhana", "Iglas"],
  "ambedkar nagar": ["Akbarpur", "Tanda", "Jalalpur", "Alapur", "Bhiti"],
  amethi: ["Amethi", "Gauriganj", "Musafirkhana", "Tiloi"],
  amroha: ["Amroha", "Dhanaura", "Hasanpur", "Naugawan Sadat"],
  auraiya: ["Auraiya", "Bidhuna", "Ajitmal"],
  ayodhya: ["Ayodhya Sadar", "Bikapur", "Milkipur", "Rudauli", "Sohawal"],
  azamgarh: ["Azamgarh Sadar", "Burhanpur", "Lalganj", "Mehnagar", "Phulpur", "Sagri", "Nizamabad", "Martinganj"],
  baghpat: ["Baghpat", "Baraut", "Khekra"],
  bahraich: ["Bahraich", "Nanpara", "Kaiserganj", "Mahsi", "Payagpur", "Mihinpurwa"],
  ballia: ["Ballia", "Bansdih", "Bairia", "Belthra Road", "Rasra", "Sikandarpur"],
  balrampur: ["Balrampur", "Tulsipur", "Utraula"],
  banda: ["Banda", "Atarra", "Baberu", "Naraini"],
  barabanki: ["Nawabganj", "Fatehpur", "Haidergarh", "Ramnagar", "Ramsanehighat", "Sirauli Gauspur"],
  bareilly: ["Bareilly", "Aonla", "Baheri", "Faridpur", "Meerganj", "Nawabganj"],
  basti: ["Basti Sadar", "Harraiya", "Bhanpur", "Rudhauli"],
  bhadohi: ["Bhadohi", "Gyanpur", "Aurai"],
  bijnor: ["Bijnor", "Chandpur", "Dhampur", "Nagina", "Najibabad"],
  budaun: ["Budaun", "Bilsi", "Bisauli", "Dataganj", "Sahaswan"],
  bulandshahr: ["Bulandshahr", "Anupshahr", "Debai", "Khurja", "Shikarpur", "Siana", "Sikandrabad"],
  chandauli: ["Chandauli", "Chakia", "Sakaldiha", "Pt. DDU Nagar", "Naugarh"],
  chitrakoot: ["Karwi", "Mau", "Rajapur", "Manikpur"],
  deoria: ["Deoria", "Barhaj", "Bhatpar Rani", "Rudrapur", "Salempur"],
  etah: ["Etah", "Aliganj", "Jalesar"],
  etawah: ["Etawah", "Bharthana", "Chakarnagar", "Jaswantnagar", "Saifai", "Takha"],
  farrukhabad: ["Farrukhabad", "Kaimganj", "Amritpur"],
  fatehpur: ["Fatehpur", "Bindki", "Khaga"],
  firozabad: ["Firozabad", "Shikohabad", "Jasrana", "Tundla", "Sirsaganj"],
  "gautam buddha nagar": ["Dadri", "Jewar", "Noida Sadar"],
  ghaziabad: ["Ghaziabad", "Loni", "Modinagar"],
  ghazipur: ["Ghazipur", "Jakhania", "Mohammadabad", "Saidpur", "Zamania", "Kasimabad", "Sevrai"],
  gonda: ["Gonda", "Colonelganj", "Mankapur", "Tarabganj"],
  gorakhpur: ["Gorakhpur Sadar", "Bansgaon", "Campierganj", "Chauri Chaura", "Gola", "Khajani", "Sahjanwa"],
  hamirpur: ["Hamirpur", "Maudaha", "Rath", "Sarila"],
  hapur: ["Hapur", "Garhmukteshwar", "Dhaulana"],
  hardoi: ["Hardoi", "Bilgram", "Sandila", "Sawayajpur", "Shahabad"],
  hathras: ["Hathras", "Sadabad", "Sikandra Rao", "Sasni"],
  jalaun: ["Orai", "Jalaun", "Kalpi", "Konch", "Madhogarh"],
  jaunpur: ["Jaunpur", "Badlapur", "Kerakat", "Machhlishahr", "Mariahu", "Shahganj"],
  jhansi: ["Jhansi", "Garautha", "Mauranipur", "Moth", "Tahrauli"],
  kannauj: ["Kannauj", "Chhibramau", "Tirwa"],
  "kanpur dehat": ["Akbarpur", "Bhognipur", "Derapur", "Maitha", "Rasulabad", "Sikandra"],
  "kanpur nagar": ["Kanpur Sadar", "Bilhaur", "Ghatampur", "Narwal"],
  kasganj: ["Kasganj", "Patiyali", "Sahawar"],
  kaushambi: ["Manjhanpur", "Chail", "Sirathu"],
  kushinagar: ["Padrauna", "Hata", "Kasia", "Tamkuhi Raj", "Khadda", "Kaptanganj"],
  "lakhimpur kheri": ["Lakhimpur", "Dhaurahra", "Gola Gokarannath", "Mohammadi", "Nighasan", "Palia"],
  lalitpur: ["Lalitpur", "Mahroni", "Talbehat", "Pali", "Madawara"],
  lucknow: ["Lucknow Sadar", "Bakshi Ka Talab", "Malihabad", "Mohanlalganj", "Sarojini Nagar"],
  maharajganj: ["Maharajganj", "Nautanwa", "Nichlaul", "Pharenda"],
  mahoba: ["Mahoba", "Charkhari", "Kulpahar"],
  mainpuri: ["Mainpuri", "Bhongaon", "Karhal", "Kishni", "Ghiror"],
  mathura: ["Mathura", "Chhata", "Mahavan", "Mant", "Goverdhan"],
  mau: ["Mau Sadar", "Ghosi", "Madhuban", "Mohammadabad Gohna"],
  meerut: ["Meerut", "Mawana", "Sardhana"],
  mirzapur: ["Mirzapur Sadar", "Chunar", "Lalganj", "Marihan"],
  moradabad: ["Moradabad", "Bilari", "Kanth", "Thakurdwara"],
  muzaffarnagar: ["Muzaffarnagar", "Budhana", "Jansath", "Khatauli"],
  pilibhit: ["Pilibhit", "Amaria", "Bisalpur", "Puranpur", "Kalinagar"],
  pratapgarh: ["Pratapgarh Sadar", "Kunda", "Lalganj", "Patti", "Raniganj"],
  prayagraj: ["Prayagraj Sadar", "Bara", "Handia", "Karchhana", "Koraon", "Meja", "Phulpur", "Soraon"],
  raebareli: ["Raebareli", "Dalmau", "Lalganj", "Maharajganj", "Salon", "Unchahar"],
  rampur: ["Rampur", "Bilaspur", "Milak", "Shahabad", "Suar"],
  saharanpur: ["Saharanpur", "Behat", "Deoband", "Nakur", "Rampur Maniharan"],
  sambhal: ["Sambhal", "Chandausi", "Gunnaur"],
  "sant kabir nagar": ["Khalilabad", "Dhanghata", "Mehdawal"],
  shahjahanpur: ["Shahjahanpur", "Jalalabad", "Kalan", "Powayan", "Tilhar"],
  shamli: ["Shamli", "Kairana", "Une"],
  shravasti: ["Bhinga", "Ikauna", "Jamunaha"],
  siddharthnagar: ["Naugarh", "Bansi", "Domariyaganj", "Itwa", "Shohratgarh"],
  sitapur: ["Sitapur", "Biswan", "Laharpur", "Mahmudabad", "Misrikh", "Sidhauli", "Maholi"],
  sonbhadra: ["Robertsganj", "Ghorawal", "Dudhi", "Obra"],
  sultanpur: ["Sultanpur", "Kadipur", "Lambhua", "Jaisinghpur", "Baldirai"],
  unnao: ["Unnao", "Bangarmau", "Bighapur", "Hasanganj", "Purwa", "Safipur"],
  varanasi: ["Varanasi Sadar", "Pindra", "Rajatalab"],
};

/** Old or other spellings of district names, as India Post and people write them. */
const ALIASES: Record<string, string> = {
  allahabad: "prayagraj",
  faizabad: "ayodhya",
  "jyotiba phule nagar": "amroha",
  "sant ravidas nagar": "bhadohi",
  "sant ravidas nagar bhadohi": "bhadohi",
  "sant ravidas nagar (bhadohi)": "bhadohi",
  kheri: "lakhimpur kheri",
  lakhimpur: "lakhimpur kheri",
  bagpat: "baghpat",
  mahrajganj: "maharajganj",
  shrawasti: "shravasti",
  "siddharth nagar": "siddharthnagar",
  "kanshiram nagar": "kasganj",
  "panchsheel nagar": "hapur",
  "bhim nagar": "sambhal",
  "prabuddh nagar": "shamli",
  "rae bareli": "raebareli",
  "gautam budh nagar": "gautam buddha nagar",
  "gautam buddh nagar": "gautam buddha nagar",
  noida: "gautam buddha nagar",
  "ambedkarnagar": "ambedkar nagar",
  "santkabir nagar": "sant kabir nagar",
  "sant kabir nagar (khalilabad)": "sant kabir nagar",
  kanpur: "kanpur nagar",
  "j.p. nagar": "amroha",
  "jp nagar": "amroha",
  budaun: "budaun",
  badaun: "budaun",
};

function key(district: string): string {
  return district.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The district's tehsils, or [] when the district is not known. */
export function upTehsils(district: string | undefined | null): string[] {
  if (!district) return [];
  const k = key(district);
  return UP_TEHSILS[ALIASES[k] ?? k] ?? [];
}
