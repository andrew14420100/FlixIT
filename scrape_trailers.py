import requests
from bs4 import BeautifulSoup
import json

# URL della sorgente
url = 'https://thepiratebay.org'

# Effettua una richiesta GET alla sorgente
response = requests.get(url)

# Verifica se la richiesta è andata a buon fine
if response.status_code == 200:
    # Analizza il contenuto HTML della pagina
    soup = BeautifulSoup(response.content, 'html.parser')

    # Trova tutti i link ai trailer in 4K
    links = soup.find_all('a', href=True)
    trailer_links = [link['href'] for link in links if '4k' in link['href'].lower()]

    # Salva i link in un file JSON
    with open('/home/emergent/user/yourwebsite/trailer_links_4k.json', 'w') as file:
        json.dump({'trailer_links': trailer_links}, file, indent=4)
else:
    print('Errore nella richiesta')
