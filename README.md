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
- Mehrspieler im Heimnetz

## Mehrspieler

Einer klickt in der App unter **Mehrspieler → Server hier starten** (oder startet `npm run server`). Die anderen geben unter **Mehrspieler** die angezeigte Adresse ein und drücken **Verbinden**. Danach startet **Spielen** die Runde für alle.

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
