# PROJECT AETHER

Open-world 3D superhero flight & modular exosuit simulation built with **Three.js**, **TypeScript**, and **Vite** for **Patch** (`patch.gg`).

## Implemented Milestones

### Milestone 1 — Playable Foundation
- **3D Metropolis:** Multi-district city with central skyscraper core, rooftop helipads, commercial/industrial/residential blocks, Central Park, waterfront harbor & cable-stayed bridge, distant mountains, cloud deck, instanced traffic, dynamic solar arc, and procedural IBL reflections.
- **Aerodynamic Flight & Locomotion:** Seamless transitions between walking/sprinting/jumping, vertical thruster takeoff (`F` or airborne `Space`), precision 3D hover, momentum-preserving flight, speed-dependent turning, quadratic drag, gravity dive assist, airbraking (`X`/`C`), supersonic shock-cone crossing (`340 m/s`), and rooftop/street landing.
- **Dual Camera & Audio:** Dynamic 3rd-person chase camera and 1st-person helmet visor camera (`V`), plus procedural Web Audio turbine, airflow, and impulse synthesis.

### Milestone 2 — Modular Suit System
- **11 Independent Modules:** `helmet`, `chest`, `propulsion`, `shoulders`, `leftArm`, `rightArm`, `leftGauntlet`, `rightGauntlet`, `leftLeg`, `rightLeg`, `auxEnergy` over an articulated tactical undersuit pilot.
- **Cinematic Assembly:** Modules launch from the orbital staging pod, fly arcing trajectories to live moving body sockets, unfold clamshell armor plates, and snap-lock with hydraulic/metallic audio.
- **Deployment Modes & Drones:** Full, Sequential, Emergency, and Combat deployment (`G` / Suit Bay `Tab` or `M`), individual summoning (`1`–`0`, `-`), reticle target dispatch (`T`), autonomous repulsor gauntlet drones (`B`), Recall All (`R`), and Strip Suit (`H`).
- **Functional Dependencies:** Propulsion modules unlock hover/supersonic speed, Aux Capacitor Cells boost energy recharge, and Helmet unlocks full visor HUD.

## Local Development

```bash
npm install
npm run dev
npm run build
```
