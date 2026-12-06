    # ---------- Hochwertige Waffen (zeigen nach -Y, Griff im Ursprung, oben = +Z)
    metal = mat("GunMetal", (0.62, 0.64, 0.68), 0.28, 0.95)
    grip_m = mat("GripRubber", (0.08, 0.08, 0.09), 0.9)
    lens = mat("Lens", (0.25, 0.9, 1.0), 0.05, 0.3, emit=(0.2, 0.8, 1.0), emit_str=2.5)
    brass = mat("Brass", (0.95, 0.72, 0.3), 0.3, 0.95)

    def rail(B, y0, y1, z, w=0.032):
        L = abs(y1 - y0)
        B.box((w, L, 0.014), (0, (y0 + y1) / 2, z), metal, bevel=0.003)
        n = int(L / 0.03)
        for k in range(n):
            B.box((w + 0.008, 0.012, 0.01), (0, y0 - 0.015 - k * 0.03 if y1 < y0 else y0 + 0.015 + k * 0.03, z + 0.01), metal, bevel=0.002)

    def screws(B, pts, r=0.008):
        for (x, y, z) in pts:
            for s in (1, -1):
                B.cyl(r, 0.006, (s * x, y, z), metal, rot=(0, 90, 0), seg=10)

    def grip(B, y=0.03, z=-0.04, ang=-18, w=0.052):
        B.box((w, 0.07, 0.16), (0, y, z), grip_m, rot=(ang, 0, 0), bevel=0.018, seg=3)
        for k in range(3):
            B.cyl(0.01, w + 0.006, (0, y - 0.035 - k * 0.006, z + 0.03 - k * 0.04), dark, rot=(0, 90, 0), seg=8)
        B.box((0.012, 0.09, 0.012), (0, y - 0.07, z + 0.06), dark, bevel=0.004)          # Abzugsbügel unten
        B.box((0.012, 0.012, 0.045), (0, y - 0.115, z + 0.085), dark, bevel=0.004)
        B.box((0.008, 0.012, 0.035), (0, y - 0.065, z + 0.095), metal, rot=(20, 0, 0), bevel=0.003)  # Abzug

    def pistol(B):
        B.box((0.05, 0.24, 0.07), (0, -0.07, 0.1), metal, bevel=0.012, seg=3)                       # Schlitten
        for k in range(6):
            B.box((0.054, 0.006, 0.05), (0, 0.02 - k * 0.012, 0.105), dark, bevel=0.001)            # Riffelung
        B.box((0.046, 0.22, 0.045), (0, -0.06, 0.05), dark, bevel=0.01, seg=2)                      # Rahmen
        B.box((0.048, 0.12, 0.02), (0, -0.12, 0.027), accent, bevel=0.006)
        B.cyl(0.014, 0.03, (0, -0.2, 0.1), dark, rot=(90, 0, 0), seg=14)
        B.box((0.012, 0.02, 0.016), (0, -0.17, 0.142), lens, bevel=0.004)                           # Leuchtkorn
        B.box((0.03, 0.02, 0.016), (0, 0.035, 0.142), dark, bevel=0.004)
        B.box((0.052, 0.05, 0.02), (0, -0.04, 0.075), glow, bevel=0.004)
        grip(B, 0.02, -0.035, -15, 0.046)
        screws(B, [(0.025, -0.02, 0.05), (0.025, -0.13, 0.05)])

    def rifle(B):
        B.box((0.074, 0.42, 0.105), (0, -0.1, 0.075), dark, bevel=0.016, seg=3)                     # Gehäuse
        B.box((0.068, 0.36, 0.05), (0, -0.09, 0.15), accent, bevel=0.012, seg=3)                    # Oberteil
        rail(B, 0.08, -0.26, 0.182)
        B.box((0.072, 0.28, 0.08), (0, -0.42, 0.095), metal, bevel=0.018, seg=3)                    # Handschutz
        for k in range(4):
            for s in (1, -1):
                B.box((0.006, 0.04, 0.012), (s * 0.037, -0.33 - k * 0.055, 0.1), glow, bevel=0.002)  # Kühlschlitze
        B.cyl(0.018, 0.24, (0, -0.66, 0.1), metal, rot=(90, 0, 0), seg=16)
        B.cyl(0.03, 0.08, (0, -0.79, 0.1), dark, rot=(90, 0, 0), seg=16)                             # Mündungsbremse
        for k in range(3):
            B.box((0.064, 0.008, 0.012), (0, -0.765 - k * 0.018, 0.1), metal, bevel=0.002)
        # gebogenes Magazin
        for k in range(4):
            B.box((0.05, 0.075, 0.06), (0, -0.14 + k * 0.012, 0.0 - k * 0.055), accent if k % 2 == 0 else dark, rot=(8 + k * 7, 0, 0), bevel=0.012, seg=2)
        grip(B)
        # Gerippe-Schaft
        B.box((0.05, 0.26, 0.03), (0, 0.24, 0.12), dark, bevel=0.01)
        B.box((0.05, 0.28, 0.03), (0, 0.25, 0.02), dark, rot=(-12, 0, 0), bevel=0.01)
        B.box((0.06, 0.05, 0.16), (0, 0.39, 0.06), grip_m, bevel=0.018, seg=3)
        B.box((0.04, 0.16, 0.05), (0, 0.26, 0.075), accent, bevel=0.012)
        # Rotpunktvisier
        B.box((0.05, 0.08, 0.05), (0, -0.04, 0.215), dark, bevel=0.012, seg=2)
        B.cyl(0.018, 0.006, (0, -0.081, 0.222), lens, rot=(90, 0, 0), seg=16)
        # Energiezelle an der Seite
        B.cyl(0.022, 0.1, (0.045, -0.12, 0.08), glow, rot=(90, 0, 0), seg=12)
        B.cyl(0.026, 0.015, (0.045, -0.07, 0.08), metal, rot=(90, 0, 0), seg=12)
        B.cyl(0.026, 0.015, (0.045, -0.17, 0.08), metal, rot=(90, 0, 0), seg=12)
        screws(B, [(0.038, 0.05, 0.05), (0.038, -0.24, 0.05), (0.038, -0.3, 0.1), (0.038, -0.54, 0.1)])

    def shotgun(B):
        B.box((0.1, 0.32, 0.11), (0, -0.05, 0.08), dark, bevel=0.022, seg=3)
        B.box((0.104, 0.12, 0.04), (0, -0.07, 0.15), accent, bevel=0.01)
        for x in (-0.026, 0.026):
            B.cyl(0.03, 0.56, (x, -0.47, 0.11), metal, rot=(90, 0, 0), seg=18)
            B.cyl(0.036, 0.04, (x, -0.74, 0.11), accent, rot=(90, 0, 0), seg=18)
            B.cyl(0.022, 0.042, (x, -0.745, 0.11), grip_m, rot=(90, 0, 0), seg=14)
        B.box((0.02, 0.5, 0.012), (0, -0.46, 0.142), metal, bevel=0.003)
        # Pumpgriff mit Rillen
        B.box((0.11, 0.18, 0.07), (0, -0.4, 0.045), wood, bevel=0.025, seg=3)
        for k in range(5):
            B.box((0.114, 0.012, 0.074), (0, -0.33 - k * 0.035, 0.045), woodd, bevel=0.004)
        # Holzschaft geschwungen
        B.box((0.07, 0.16, 0.1), (0, 0.17, 0.075), wood, rot=(6, 0, 0), bevel=0.025, seg=3)
        B.box((0.07, 0.16, 0.12), (0, 0.31, 0.05), wood, rot=(14, 0, 0), bevel=0.03, seg=3)
        B.box((0.075, 0.03, 0.14), (0, 0.4, 0.04), grip_m, rot=(14, 0, 0), bevel=0.012)
        grip(B, 0.04, -0.03, -20, 0.056)
        # Patronenhalter
        for k in range(4):
            B.cyl(0.013, 0.055, (0.058, -0.02 - k * 0.032, 0.085), red, rot=(0, 90, 0), seg=10)
            B.cyl(0.014, 0.012, (0.083, -0.02 - k * 0.032, 0.085), brass, rot=(0, 90, 0), seg=10)
        B.box((0.012, 0.14, 0.05), (0.052, -0.07, 0.085), grip_m, bevel=0.004)
        B.box((0.104, 0.05, 0.03), (0, -0.16, 0.16), glow, bevel=0.006)

    def sniper(B):
        B.box((0.075, 0.5, 0.1), (0, -0.1, 0.075), dark, bevel=0.016, seg=3)
        B.box((0.07, 0.42, 0.045), (0, -0.1, 0.14), accent, bevel=0.012)
        B.cyl(0.022, 0.62, (0, -0.66, 0.1), metal, rot=(90, 0, 0), seg=16)
        for k in range(5):
            B.cyl(0.025, 0.04, (0, -0.42 - k * 0.09, 0.1), dark, rot=(90, 0, 0), seg=16)              # Kühlringe
        B.cyl(0.034, 0.1, (0, -1.0, 0.1), dark, rot=(90, 0, 0), seg=16)
        for k in range(3):
            B.box((0.074, 0.01, 0.016), (0, -0.97 - k * 0.025, 0.1), metal, bevel=0.002)
        # Zielfernrohr
        B.cyl(0.034, 0.34, (0, -0.12, 0.225), dark, rot=(90, 0, 0), seg=24)
        B.cyl(0.048, 0.08, (0, -0.31, 0.225), dark, rot=(90, 0, 0), r2=0.036, seg=24)
        B.cyl(0.042, 0.06, (0, 0.07, 0.225), dark, rot=(90, 0, 0), r2=0.034, seg=24)
        B.cyl(0.04, 0.005, (0, -0.352, 0.225), lens, rot=(90, 0, 0), seg=24)
        B.cyl(0.032, 0.005, (0, 0.1, 0.225), lens, rot=(90, 0, 0), seg=24)
        B.cyl(0.02, 0.035, (0.04, -0.12, 0.225), accent, rot=(0, 90, 0), seg=14)
        B.cyl(0.02, 0.035, (0, -0.12, 0.262), accent, seg=14)
        for y in (-0.2, -0.04):
            B.box((0.03, 0.03, 0.06), (0, y, 0.18), metal, bevel=0.006)
        # Verschluss
        B.cyl(0.008, 0.07, (0.05, 0.06, 0.11), metal, rot=(0, 90, 0), seg=8)
        B.sph(0.016, (0.088, 0.06, 0.11), metal)
        # Schaft mit Wangenauflage
        B.box((0.06, 0.34, 0.1), (0, 0.3, 0.06), accent, bevel=0.025, seg=3)
        B.box((0.05, 0.16, 0.035), (0, 0.27, 0.13), grip_m, bevel=0.012)
        B.box((0.065, 0.035, 0.15), (0, 0.48, 0.05), grip_m, bevel=0.012)
        B.box((0.05, 0.08, 0.14), (0, -0.16, -0.02), dark, rot=(6, 0, 0), bevel=0.012)                # Magazin
        grip(B, 0.06, -0.035, -16, 0.05)
        # eingeklapptes Zweibein
        for x in (-0.018, 0.018):
            B.cyl(0.008, 0.26, (x, -0.62, 0.065), metal, rot=(90, 0, 0), seg=8)
        B.box((0.06, 0.03, 0.025), (0, -0.5, 0.07), dark, bevel=0.006)
        B.box((0.08, 0.18, 0.012), (0, -0.1, 0.03), glow, bevel=0.004)

    def smg(B):
        B.box((0.066, 0.3, 0.1), (0, -0.06, 0.075), dark, bevel=0.016, seg=3)
        B.box((0.06, 0.22, 0.04), (0, -0.07, 0.14), accent, bevel=0.01)
        rail(B, 0.04, -0.18, 0.165, 0.028)
        B.cyl(0.032, 0.2, (0, -0.31, 0.085), metal, rot=(90, 0, 0), seg=18)                           # Schalldämpfer
        for k in range(4):
            B.cyl(0.035, 0.012, (0, -0.24 - k * 0.04, 0.085), dark, rot=(90, 0, 0), seg=18)
        B.box((0.045, 0.06, 0.25), (0, -0.12, -0.08), accent, rot=(4, 0, 0), bevel=0.012, seg=2)       # langes Magazin
        B.box((0.048, 0.062, 0.03), (0, -0.125, -0.2), dark, bevel=0.008)
        B.box((0.035, 0.04, 0.1), (0, -0.2, 0.0), grip_m, rot=(-8, 0, 0), bevel=0.012)                 # Vordergriff
        grip(B, 0.03, -0.035, -14, 0.048)
        for z in (0.12, 0.04):
            B.box((0.022, 0.2, 0.022), (0, 0.15, z), metal, bevel=0.006)                              # Klappschaft
        B.box((0.05, 0.03, 0.12), (0, 0.26, 0.08), grip_m, bevel=0.01)
        B.box((0.07, 0.1, 0.02), (0, -0.05, 0.12), glow, bevel=0.004)
        screws(B, [(0.034, 0.0, 0.05), (0.034, -0.15, 0.05)])

    def hammer(B):
        B.cyl(0.024, 0.72, (0, 0, 0.18), wood, seg=12)
        for z in (-0.12, -0.06, 0.0):
            B.cyl(0.028, 0.035, (0, 0, z), grip_m, seg=12)
        B.cyl(0.032, 0.05, (0, 0, -0.19), accent, seg=12)
        B.box((0.2, 0.1, 0.1), (0.03, 0, 0.56), metal, bevel=0.022, seg=3)
        B.cyl(0.062, 0.06, (0.155, 0, 0.56), metal, rot=(0, 90, 0), seg=20)
        B.cyl(0.066, 0.02, (0.19, 0, 0.56), accent, rot=(0, 90, 0), seg=20)
        for s in (1, -1):
            B.cyl(0.03, 0.16, (-0.13, 0.025 * s, 0.55), metal, rot=(0, -100, 0), r2=0.004, seg=10)    # Klaue
        B.box((0.1, 0.104, 0.02), (0.03, 0, 0.56), glow, bevel=0.005)
        B.box((0.06, 0.11, 0.06), (0.0, 0, 0.5), accent, bevel=0.01)

