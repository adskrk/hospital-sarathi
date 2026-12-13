"""Generates kb.json from the curated phrase lists below.

PROTOTYPE KNOWLEDGE BASE: symptom/service -> department mappings were drafted for a demo and
MUST be reviewed and approved by hospital/clinical staff before any real deployment.
"""
import json
from pathlib import Path

KB = {
"cardiology": """
I have a heart problem
I have heart pain
my heart hurts and I feel breathless
I have a heart-related medical problem
I need to get my heart checked
my heart beats very fast and I feel palpitations
I need a heart checkup
I want an ECG done and to see a heart specialist
my father has heart disease and needs a cardiologist
high cholesterol and a possible heart blockage
I had bypass surgery and need a follow up
my heart feels weak and I get tired quickly
मुझे दिल की बीमारी है
मेरा दिल बहुत तेज धड़कता है
दिल का चेकअप कराना है
हार्ट की समस्या है कहाँ जाऊं
हार्ट रिलेटेड इश्यूज के लिए कहाँ जाऊं
हार्ट की समस्या है कहाँ जाना चाहिए
मुझे हार्ट प्रॉब्लम है
हार्ट चेकअप कहाँ होगा
मुझे ईसीजी करवाना है
पिताजी को हृदय रोग है उन्हें दिखाना है
నాకు గుండె సమస్య ఉంది
నాకు గుండె పరీక్ష చేసుకోవాలి ఎక్కడికి వెళ్లాలి
హార్ట్ చెకప్ చేయించుకోవాలి
హార్ట్ చెకప్ చేయించుకోవాలి Where should I go
నా గుండె చాలా వేగంగా కొట్టుకుంటోంది
గుండె చెకప్ చేయించుకోవాలి
నాన్నకు గుండె జబ్బు ఉంది ఎక్కడ చూపించాలి
ఈసీజీ తీయించుకోవాలి
naaku gunde problem undi
gunde sambandhinchina samasya undi
dil ki problem hai kahan dikhana hai
heart ki dikkat hai doctor ko dikhana hai
heart related issues keliye kahan javu
""",
"orthopaedics": """
I fractured my hand
my leg is broken
I have a broken arm
I have a broken bone and need an x-ray and treatment
my arm is broken
I have a bone fracture and need treatment
my arm is in plaster and I need a follow up
I have severe knee pain when walking
I have severe back pain and cannot bend
I twisted my ankle and it is swollen
my shoulder is dislocated
joint pain and arthritis in my knees
I fell down and hurt my wrist
slipped disc and spine problem
I cannot lift my arm after the injury
ligament injury while playing football
my hand was broken where should I reach
मेरा हाथ टूट गया है
पैर में फ्रैक्चर हुआ है
हड्डी टूट गई है
घुटने में बहुत दर्द है
कमर दर्द की वजह से चल नहीं पा रहा
कंधा उतर गया है
गिरने से कलाई में चोट लगी है
जोड़ों का दर्द है
पैर में मोच आ गई है
मेरा हाथ फ्रैक्चर हुआ कहा जा
నా చేయి విరిగింది
కాలు ఫ్రాక్చర్ అయింది
ఎముక విరిగింది
మోకాలి నొప్పి ఎక్కువగా ఉంది
నడుము నొప్పి భరించలేకపోతున్నాను
భుజం నొప్పిగా ఉంది
కీళ్ల నొప్పులు ఉన్నాయి
కింద పడి చేతికి దెబ్బ తగిలింది
కాలు బెణికింది
naaku cheyyi virigindi
cheyyi fracture ayyindi ekkadiki vellali
pair mein fracture hua hai kahan jaana chahiye
haddi toot gayi hai
ghutne mein dard hai
kamar dard bahut hai
mokalu noppi ga undi
emuka virigindi
""",
"neurology": """
I have severe headaches
I get migraines very often
I feel dizzy and lose my balance
my hands shake and tremble
I have numbness in my fingers and legs
I have epilepsy and need a follow up
my father keeps forgetting things
I have a nerve problem
I have a brain problem
tingling and weakness in my arms
मुझे बहुत सिर दर्द होता है
माइग्रेन की समस्या है
मुझे चक्कर आते हैं
हाथ पैर सुन्न हो जाते हैं
दिमाग की समस्या है
मिर्गी के दौरे आते हैं
हाथ कांपते हैं
नसों में दर्द रहता है
నాకు తరచుగా తలనొప్పి వస్తోంది
తల తిరుగుతోంది
చేతులు కాళ్లు మొద్దుబారుతున్నాయి
మెదడు సమస్య ఉంది
మైగ్రేన్ సమస్య ఉంది
నరాల బలహీనత ఉంది
చేతులు వణుకుతున్నాయి
naaku thala noppi ekkuva ga undi
sir dard rehta hai kahan jaun
chakkar aate hain
medadu samasya undi
naralu noppi ga undi
""",
"general-medicine": """
I have a fever
I have a cold and cough
I have stomach pain and vomiting
I have loose motions
I need to check my sugar and diabetes
my blood pressure is high
I have body pain and weakness
I am not feeling well
I want a general checkup
I have acidity and gas problems
मुझे बुखार है
खांसी जुकाम हो गया है
पेट दर्द और उल्टी हो रही है
दस्त हो रहे हैं
शुगर की जांच और इलाज कराना है
बीपी बढ़ा हुआ है
कमजोरी और बदन दर्द है
तबीयत ठीक नहीं है
सामान्य चेकअप करवाना है
నాకు జ్వరం వచ్చింది
దగ్గు జలుబు ఉంది
కడుపు నొప్పి వాంతులు అవుతున్నాయి
విరేచనాలు అవుతున్నాయి
షుగర్ ఉంది డాక్టర్‌కి చూపించుకోవాలి
బీపీ ఎక్కువగా ఉంది
ఒళ్ళు నొప్పులు నీరసంగా ఉంది
ఆరోగ్యం బాగోలేదు
naaku jwaram vachindi
bukhar hai doctor ko dikhana hai
pet dard aur ulti ho rahi hai
tabiyat theek nahi hai
kadupu noppi ga undi
""",
"paediatrics": """
my child has a fever
my baby is not feeding properly
baby vaccination
newborn checkup
my son has a cough and cold
my daughter has stomach pain
my toddler is vomiting
I need a kids doctor
my infant cries a lot
मेरे बच्चे को बुखार है
बच्चे का टीकाकरण कराना है
नवजात शिशु का चेकअप
बेटी को खांसी है
बच्चा दूध नहीं पी रहा
बच्चों के डॉक्टर को दिखाना है
నా పిల్లవాడికి జ్వరం వచ్చింది
పాపకు టీకాలు వేయించాలి
పసిబిడ్డ చెకప్ చేయించాలి
మా అబ్బాయికి దగ్గు ఉంది
పిల్లల డాక్టర్ ఎక్కడ ఉంటారు
bachche ko bukhar hai
pillalaki jwaram vachindi
papa ki vaccine vesukovali
chinna pillala doctor ekkada
""",
"blood-lab": """
I need a blood test
I have to give a blood sample
fasting sugar test
I want to collect my lab report
urine test
CBC and thyroid test
the doctor asked me to get tests done
खून की जांच करवानी है
ब्लड टेस्ट कहाँ होता है
लैब से रिपोर्ट लेनी है
पेशाब की जांच करवानी है
सैंपल देना है
రక్త పరీక్ష చేయించుకోవాలి
బ్లడ్ టెస్ట్ ఎక్కడ
ల్యాబ్ రిపోర్ట్ తీసుకోవాలి
మూత్ర పరీక్ష చేయించాలి
రక్తం శాంపిల్ ఇవ్వాలి
blood test kahan hoga
raktha pariksha ekkada
report lena hai lab se
""",
"pharmacy": """
where can I buy medicines
I have a prescription to collect medicines
I need tablets from the medical shop
collect my medicines after consultation
दवाई कहाँ मिलेगी
पर्चे की दवा लेनी है
मेडिकल स्टोर कहाँ है
మందులు ఎక్కడ దొరుకుతాయి
ప్రిస్క్రిప్షన్ మందులు కావాలి
మెడికల్ షాపు ఎక్కడ ఉంది
dawai kahan milegi
mandulu ekkada techukovali
""",
"registration": """
I want to register as a new patient
I want to book an appointment
I need an OPD ticket
I want to get my patient card made
first time visit registration
नया मरीज पंजीकरण कराना है
अपॉइंटमेंट लेना है
ओपीडी पर्ची बनवानी है
कार्ड बनवाना है
కొత్త రోగిగా నమోదు చేసుకోవాలి
అపాయింట్మెంట్ బుక్ చేయాలి
ఓపీ చీటీ తీసుకోవాలి
registration kahan hota hai
appointment book karna hai
OP chiti ekkada teesukovali
""",
"general-enquiry": """
I do not know where to go
I need some information
where is the help desk
who can guide me in the hospital
मुझे समझ नहीं आ रहा कहाँ जाऊं
मुझे जानकारी चाहिए
पूछताछ काउंटर कहाँ है
ఎక్కడికి వెళ్లాలో తెలియడం లేదు
నాకు సమాచారం కావాలి
విచారణ కౌంటర్ ఎక్కడ ఉంది
""",
"x-ray": """
I need an x-ray
I have to get an x-ray of my chest
मुझे एक्स-रे करवाना है
ఎక్స్-రే తీయించుకోవాలి
""",
"ct-scan": """
I need a CT scan
doctor advised a CT scan of my head
सीटी स्कैन करवाना है
సిటీ స్కాన్ చేయించాలి
""",
"mri-scan": """
I need an MRI scan
doctor advised an MRI of my spine
एमआरआई करवाना है
ఎంఆర్ఐ స్కాన్ చేయించాలి
""",
"ultrasound": """
I need an ultrasound of my abdomen
I want to get a sonography done
अल्ट्रासाउंड करवाना है
అల్ట్రాసౌండ్ స్కాన్ చేయించాలి
""",
"unsupported": """
my eyes are red and my vision is blurry
I need an eye doctor for cataract
I have ear pain and hearing loss
I have a throat infection and sinus problem
I have a tooth ache and need a dentist
skin rash and itching I need a dermatologist
my hair is falling a lot
I am pregnant and need a gynaecologist
I have period problems
kidney stones and urine infection
I feel depressed and have anxiety
I need cancer treatment and chemotherapy
I have piles and need surgery
आंख में दर्द और धुंधला दिखता है
कान में दर्द है
दांत में दर्द है डेंटिस्ट को दिखाना है
त्वचा में खुजली और दाने हैं
गर्भावस्था की जांच करवानी है
गुर्दे की पथरी है
కంటి సమస్య ఉంది కంటి డాక్టర్ కావాలి
చెవి నొప్పిగా ఉంది
పంటి నొప్పి ఉంది
చర్మ సమస్య దురద ఉంది
గర్భిణీ చెకప్ కోసం వచ్చాను
కిడ్నీలో రాళ్లు ఉన్నాయి
aankh mein dard hai
kaan dard hai
danth dard hai
pallu noppi dentist ekkada
kanti doctor ekkada untaru
""",
"reject": """
where is the cafeteria
where is the parking
which bus goes to the railway station
what is the weather today
tell me a joke
who are you
how are you
what time is it
where is the ATM
my friend is a heart surgeon
I bought a heart shaped balloon
a movie about a broken heart
I have a broken heart
my heart is broken
you broke my heart
I am heartbroken
this is a broken-heart story
she broke his heart in the story
how to cook rice
what is the cricket score
hello
thank you
where is the restroom
कैफेटेरिया कहाँ है
पार्किंग कहाँ है
आज मौसम कैसा है
कोई चुटकुला सुनाओ
बस स्टैंड कहाँ है
क्रिकेट स्कोर क्या है
క్యాంటీన్ ఎక్కడ ఉంది
పార్కింగ్ ఎక్కడ
ఈ రోజు వాతావరణం ఎలా ఉంది
జోక్ చెప్పు
బస్ స్టాండ్ ఎక్కడ ఉంది
canteen ekkada undi
parking kahan hai
""",
}

entries = []
for label, block in KB.items():
    for line in block.strip().splitlines():
        line = line.strip()
        if line:
            entries.append({"id": label, "text": line})
Path(__file__).with_name("kb.json").write_text(
    json.dumps({"prototype": True, "note": "Requires clinical validation before real deployment.",
                "entries": entries}, ensure_ascii=False, indent=1),
    encoding="utf-8",
)
print(len(entries), "entries")
