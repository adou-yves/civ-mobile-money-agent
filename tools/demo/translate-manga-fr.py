# Builds docs/manga/source/book-*-fr.html from the English books. Run from docs/manga/source.
import re
T = {
# shared
"Koffi · customer": "Koffi · client",
"Mariam · customer": "Mariam · cliente",
"An illustrated story of the demo app. Fictional company, people and amounts.": "Une histoire illustrée de l’application de démonstration. Entreprise, personnages et montants fictifs.",
"THE END": "FIN",
"PAID FIRST": "PAYÉ D’ABORD",
"CHAPTER": "CHAPITRE",
# agents
"Edition 1 · Agents + GAB, zero cash at the counter": "Édition 1 · Agents + GAB, zéro espèces au guichet",
"EDITION 1 · AGENTS + GAB": "ÉDITION 1 · AGENTS + GAB",
"ZERO CASH<br>AT THE<br>COUNTER!": "ZÉRO<br>ESPÈCES AU<br>GUICHET !",
"Mobile money in Abidjan: the agent serves, the GAB handles the notes.": "Le mobile money à Abidjan : l’agent sert, le GAB gère les billets.",
"Awa · agent, Plateau": "Awa · agente, Plateau",
"GAB · the machine that handles the notes": "GAB · la machine qui gère les billets",
"Abidjan, 7:30 AM. Awa opens the Plateau point of sale.": "Abidjan, 7 h 30. Awa ouvre le point de vente du Plateau.",
"My own 6-digit PIN. Nobody else knows it.": "Mon code PIN à 6 chiffres. Personne d’autre ne le connaît.",
"No cash drawer here. My GAB holds the notes!": "Pas de caisse ici. C’est mon GAB qui garde les billets !",

"A customer arrives.": "Un client arrive.",
"Good morning! 50,000 F to put on my Orange Money, please.": "Bonjour ! Je veux mettre 50 000 F sur mon Orange Money, s’il vous plaît.",
"Keep your notes! I give you a code, the GAB takes them.": "Gardez vos billets ! Je vous donne un code, le GAB les prend.",
"RULE NO. 1": "RÈGLE N° 1",
"Agents never take or hand over notes. Every point has a GAB that takes and pays the cash. The agent works only with e-money.": "L’agent ne prend ni ne remet jamais de billets. Chaque point a un GAB qui reçoit et paie les espèces. L’agent ne gère que la monnaie électronique.",
"WHY?": "POURQUOI ?",
"No cash to count, guard or lose at the counter: safer for the agent, simpler for head office.": "Pas d’espèces à compter, garder ou perdre au guichet : plus sûr pour l’agent, plus simple pour le siège.",
"SAFE!": "SÛR !",
"Your code: valid 15 minutes, once, and only on this GAB.": "Votre code : valable 15 minutes, une seule fois, et seulement sur ce GAB.",
"10,000... 20,000... 50,000!": "10 000… 20 000… 50 000 !",
"Notes counted. Nobody at the point touched them!": "Billets comptés. Personne au point ne les a touchés !",
"Already on my Orange Money!": "Déjà sur mon Orange Money !",
"AUTOMATIC": "AUTOMATIQUE",
"The e-money leaves by itself once the GAB has counted. If the transfer fails, Awa sends it from her app.": "La monnaie électronique part toute seule dès que le GAB a compté. Si le transfert échoue, Awa l’envoie depuis son application.",
"20,000 F from my Wave, please. Here is my QR.": "20 000 F depuis mon Wave, s’il vous plaît. Voici mon QR.",
"I scan it and approve with my secret code.": "Je le scanne et je valide avec mon code secret.",
"With Orange Money, the customer can give a code received by SMS instead.": "Avec Orange Money, le client peut aussi donner un code reçu par SMS.",
"The SMS says... 095752!": "Le SMS dit… 095752 !",
"The GAB pays the notes only after the operator has confirmed the payment.": "Le GAB ne paie les billets qu’une fois le paiement confirmé par l’opérateur.",
"Thank you!": "Merci !",
"6 PM. Awa is busy with another customer...": "18 h. Awa est occupée avec un autre client…",
"No need to wait: small amounts, I do them alone at the GAB.": "Pas besoin d’attendre : les petits montants, je les fais seule au GAB.",
"Orange sent me a code by SMS. Typed!": "Code SMS d’Orange : tapé !",
"150,000 F? The GAB says: see the agent.": "150 000 F ? Le GAB dit : voyez l’agent.",
"I check your ID and give you a code. The GAB pays, as always.": "Je vérifie votre pièce et je vous donne un code. Le GAB paie, comme toujours.",
"NOTHING TO TAKE": "RIEN À ENCAISSER",
"\"Other\" offers no counter deposit or withdrawal: the app has no cash button at all.": "« Autre » ne propose ni dépôt ni retrait au guichet : l’application n’a aucun bouton espèces.",
"SELF-SERVICE": "LIBRE-SERVICE",
"Alone at the GAB below the ID threshold.": "Seul au GAB sous le seuil d’identification.",
"Meanwhile, at Adjamé...": "Pendant ce temps, à Adjamé…",
"Notes jammed in cassette 2! And a customer wants 20,000 F...": "Billets coincés dans la cassette 2 ! Et un client veut 20 000 F…",
"Before, I would have paid from a drawer. Not any more.": "Avant, j’aurais payé avec la caisse. Plus maintenant.",
"The app already shows the nearest working GABs.": "L’application affiche déjà les GAB en service les plus proches.",
"Plateau: 4.8 km. Cocody: 5.5 km.": "Plateau : 4,8 km. Cocody : 5,5 km.",
"GO!": "GO !",
"Plateau it is! Same wallet, same service.": "Va pour le Plateau ! Même portefeuille, même service.",
"EVEN WHEN IT BREAKS": "MÊME EN PANNE",
"No cash at the counter, ever. Head office is alerted at once and sends the technician.": "Jamais d’espèces au guichet. Le siège est alerté tout de suite et envoie le technicien.",
"Repair on its way!": "Le dépanneur arrive !",
"Head office, Mme Koné, on her laptop.": "Au siège, Mme Koné, sur son ordinateur.",
"Network value, today\\'s totals, and how many GABs serve.": "Valeur du réseau, totaux du jour, et combien de GAB servent.",
"Adjamé in fault, Cocody low on cash: I see it at once.": "Adjamé en panne, Cocody à court de billets : je le vois tout de suite.",
"GAB cash comes from head office\\'s cash-in-transit company, never from the agent.": "Les billets du GAB viennent du convoyeur de fonds du siège, jamais de l’agent.",
"5 wrong PINs: locked. Only head office unlocks.": "5 codes PIN faux : bloqué. Seul le siège débloque.",
"SECURITY": "SÉCURITÉ",
"Idle 30 min: signed out. Every action is journaled.": "30 min sans activité : déconnecté. Chaque action est journalisée.",
"See you tomorrow!": "À demain !",
"A morning at Plateau": "Un matin au Plateau",
"A deposit without touching cash": "Un dépôt sans toucher aux espèces",
"Withdrawals paid by QR or SMS code": "Retraits payés par QR ou code SMS",
"Self-service, and no cash button": "Libre-service, et aucun bouton espèces",
"The GAB is down: no panic": "Le GAB est en panne : pas de panique",
"Head office keeps watch": "Le siège veille",
# gab
"Edition 2 · 100 % GAB": "Édition 2 · 100 % GAB",
"EDITION 2 · 100 % GAB": "ÉDITION 2 · 100 % GAB",
"THE GAB<br>DOES IT<br>ALL!": "LE GAB<br>FAIT<br>TOUT !",
"No counter, no queue: customers deposit and withdraw alone, head office keeps the machines running.": "Ni guichet ni file : les clients déposent et retirent seuls, le siège fait tourner les machines.",
"Mme Koné · head office": "Mme Koné · siège",
"Abidjan, Cocody. 9 PM. The shops are closed... but not the GAB.": "Abidjan, Cocody. 21 h. Les boutiques sont fermées… mais pas le GAB.",
"No agent? No problem. Two buttons, that\\'s all.": "Pas d’agent ? Pas de souci. Deux boutons, c’est tout.",
"Wave QR scanned, 27,000 F of notes in!": "QR Wave scanné, 27 000 F de billets dedans !",
"HOW IT WORKS": "COMMENT ÇA MARCHE",
"The customer scans the QR of their Orange, MTN, Moov or Wave app (or types their number), inserts notes, and the e-money is sent to their wallet at once.": "Le client scanne le QR de son application Orange, MTN, Moov ou Wave (ou tape son numéro), insère ses billets, et la monnaie électronique arrive aussitôt sur son compte.",
"NO ID BELOW 100 000 F": "SANS PIÈCE SOUS 100 000 F",
"Small deposits and withdrawals need nothing else. Above, the GAB reads the ID card.": "Les petits dépôts et retraits n’en demandent pas plus. Au-delà, le GAB lit la pièce d’identité.",
"250,000 F from my MTN MoMo for the shop.": "250 000 F de mon MTN MoMo pour la boutique.",
"Show me your ID card, please!": "Votre pièce d’identité, s’il vous plaît !",
"Then the customer pays from their phone: MTN sends a payment request.": "Puis le client paie depuis son téléphone : MTN envoie une demande de paiement.",
"A request for 250,000 F... I approve with my secret code.": "Une demande de 250 000 F… je valide avec mon code secret.",
"LIMITS": "PLAFONDS",
"Without ID: up to 99,999 F. With the ID read by the GAB: up to 1,000,000 F per operation.": "Sans pièce : jusqu’à 99 999 F. Avec la pièce lue par le GAB : jusqu’à 1 000 000 F par opération.",
"Notes come out only once the operator confirms the payment.": "Les billets ne sortent qu’une fois le paiement confirmé par l’opérateur.",
"Head office. Mme Koné runs the whole network from one app.": "Au siège, Mme Koné pilote tout le réseau depuis une seule application.",
"5 GABs, 4 serving customers, 100 % self-service.": "5 GAB, 4 servent les clients, 100 % libre-service.",

"Adjamé jammed, Cocody low on notes!": "Adjamé bloqué, Cocody à court de billets !",
"EVERY FEW SECONDS": "TOUTES LES QUELQUES SECONDES",
"Each GAB sends a signed status: cash in the cassettes, faults, door, counters.": "Chaque GAB envoie un état signé : billets dans les cassettes, pannes, porte, compteurs.",
"One remote command: \"out of service\" while the technician comes.": "Une commande à distance : « hors service » en attendant le technicien.",
"One site: charge, collect, top up the float, close the day.": "Un site : charger, collecter, recharger le float, clôturer la journée.",
"2,000,000 F for Plateau tonight.": "2 000 000 F pour le Plateau ce soir.",
"Cassettes full, thank you!": "Cassettes pleines, merci !",
"The cash-in-transit company loads and empties the GABs for head office.": "Le convoyeur remplit et vide les GAB pour le siège.",
"FLOAT": "FLOAT",
"When a wallet float runs low, the GAB accepts smaller deposits. Head office tops it up or moves it from another site.": "Quand le float d’un portefeuille baisse, le GAB accepte des dépôts plus petits. Le siège le recharge ou le transfère d’un autre site.",
"Float moved from Yopougon. Done!": "Float transféré depuis Yopougon. C’est fait !",
"A deposit at 9 PM, alone": "Un dépôt à 21 h, en solo",
"A big withdrawal: the GAB reads the ID": "Un gros retrait : le GAB lit la pièce",
"Head office sees every GAB": "Le siège voit chaque GAB",
"Keeping the GABs full": "Des GAB toujours pleins",
}
NB = ' '
def fr(s):
    s = re.sub(r'(\d) (?=\d{3}\b)', '\\1'+NB, s); s = re.sub(r'(\d) (F|km|min|h)\b', '\\1'+NB+'\\2', s); s = re.sub(r'(\d) (?=\d{3}\b)', '\\1'+NB, s)
    return re.sub(r' ([!?:;])', NB + r'\1', s).replace('« ', '«' + NB).replace(' »', NB + '»')
for book in ('agents', 'gab'):
    s = open(f'book-{book}.html').read()
    # longest first so sub-strings don't clash
    for en in sorted(T, key=len, reverse=True):
        q = en
        for pat in (f"'{q}'", f">{q}<"):
            if pat in s:
                s = s.replace(pat, pat[0] + fr(T[en]) + pat[-1])
    s = s.replace('<html lang="en">', '<html lang="fr">')
    s = s.replace("'CHAPTER ", "'CHAPITRE ")
    s = s.replace("<title>Kiosque Express · Edition 1 · Agents + GAB</title>", "<title>Kiosque Express · Édition 1 · Agents + GAB</title>")
    s = s.replace("<title>Kiosque Express · Edition 2 · 100 % GAB</title>", "<title>Kiosque Express · Édition 2 · 100 % GAB</title>")
    s = s.replace("S('ZERO!', 400, 270, 58, 12, 'teal')", "S('ZÉRO\u00a0!', 360, 270, 50, 12, 'teal')")
    s = s.replace("S('LIVE', 960, 70, 70, 10, 'teal')", "S('EN DIRECT', 880, 70, 52, 10, 'teal')")
    open(f'book-{book}-fr.html', 'w').write(s)
    # report untranslated literals
    left = re.findall(r"(?:B|C|F|CAST)\('([^']*[a-z]{3}[^']*)'", s)
    print(book, 'left:', [l for l in left if not any(ch in l for ch in 'éèàùçôêâ’')][:20])
