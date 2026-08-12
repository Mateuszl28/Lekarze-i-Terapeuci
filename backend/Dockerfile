FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev || npm install --omit=dev
COPY . .
# Katalogi na pliki poza drzewem serwowanym statycznie: zyciorysy kandydatow i umowy.
RUN mkdir -p private-uploads/cvs private-uploads/umowy
EXPOSE 4000

# Punkt startowy PRODUKCYJNY.
#
# Wczesniej bylo tu start-demo.js - wariant demonstracyjny, ktory zaklada konta
# testowe, w tym konto administratora z haslem zapisanym w kodzie. Poniewaz jest
# to jedyny Dockerfile w tym katalogu, a wdrozenie produkcyjne buduje obraz
# wlasnie z niego, konta powstawalyby rowniez na produkcji.
#
# Srodowisko demonstracyjne nadpisuje to polecenie w swoim pliku compose
# (demo-deploy/docker-compose.yml, klucz `command`). Wariant demonstracyjny musi
# byc wybierany JAWNIE, nie domyslnie.
CMD ["node", "index.js"]
