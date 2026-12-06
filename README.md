# Inselsturm

Ein eigenes Insel-Battle-Royale für Windows: 40 Spieler landen auf einer großen Insel, sammeln Waffen aus Truhen, bauen Wände und Rampen und kämpfen, bis nur noch einer übrig ist – während der Sturm die Insel immer kleiner macht.

## Spielen

- **Windows-App:** Unter *Releases* die ZIP-Datei laden (`x64` für die meisten PCs, `arm64` für ARM-Laptops), entpacken und `Inselsturm.exe` starten.
- **Aus dem Quellcode:** `npm install`, dann `npm run dev` (Browser) oder `npm run app` (App-Fenster).

## Inhalt

- Große Insel mit 12 Orten (u. a. Glanzstadt, Felsenfort, Kraterbucht), über 100 Truhen und Hunderten Beute-Plätzen
- 5 Waffen in 5 Seltenheitsstufen, Heilung und Schild, Bauen mit Holz und Stein
- Computergegner in drei Schwierigkeitsstufen
- Lobby mit Spind (8 Outfits, Freischaltung über Stufen), Karriere-Statistik und Einstellungen
- Mehrspieler übers Internet und im Heimnetz, mit Anti-Cheat auf dem Server

## Mehrspieler

Es gibt drei Wege, zusammen zu spielen. Alle verbinden sich unter **Mehrspieler** mit einer Adresse und drücken **Verbinden**, danach startet **Spielen** die Runde für alle.

1. **Online-Server (wie bei großen Spielen):** Der Server läuft rund um die Uhr im Internet bei [Render](https://render.com).
   Einmalig: Bei Render mit GitHub anmelden → **New** → **Blueprint** → dieses Projekt wählen → **Apply**.
   Der offizielle Server ist `inselsturm-server.onrender.com` – er steht in der App schon als Adresse drin, einfach **Verbinden** drücken. Im kostenlosen Tarif schläft der Server nach 15 Minuten ohne Spieler und braucht beim ersten Verbinden bis zu 1 Minute zum Aufwachen.
2. **Online freigeben vom eigenen PC:** In der App **🌍 Online freigeben** klicken. Die App zeigt eine Adresse wie `wort-wort-wort.trycloudflare.com`, die du Freunden schickst (Cloudflare-Tunnel, kostenlos, ohne Konto; dein PC muss laufen, die Adresse ist bei jedem Start neu).
3. **Heimnetz:** In der App **🏠 Server hier starten** (oder `npm run server`), Freunde im selben WLAN geben die angezeigte Adresse ein.

Der Server entscheidet über Leben, Schaden, Munition, Beute und den Sturm. Er prüft jede Aktion: Laufgeschwindigkeit und Teleports, Feuerrate, Magazin, Reichweite und ob die Waffe dem Spieler wirklich gehört. Ungültige Aktionen werden abgelehnt, bei zu vielen fliegt der Spieler raus.

## Steuerung

| Taste | Aktion |
| --- | --- |
| W A S D / Maus | Laufen / Umsehen |
| Linke / rechte Maustaste | Schießen oder Schlagen / Zielen |
| Shift / Strg beim Sprinten | Sprinten / Rutschen |
| F | Schlagen mit dem Hammer |
| Leertaste | Springen, Abspringen, Gleiter |
| E | Truhe öffnen, aufheben |
| R | Nachladen |
| 1 – 6 | Hammer und Inventar |
| Z / X / C | Wand / Rampe / Boden bauen |
| Q / T | Bauteil drehen / Material wechseln |
| M / Tab / Esc | Karte / Spielerliste / Pause |

## Technik

three.js, Vite, Electron, Node-Server mit `ws`. Alle 3D-Modelle sind selbst erstellt mit Blender-Skripten (`blender/modelle.py`, Aufruf: `npm run modelle`, Blender muss installiert sein).
