# InfanteChallenge — LoL SoloQ & Valorant Competitivo

Aplicación web estilo **SoloQChallenge** diseñada para **4 amigos** compitiendo por ver quién sube más de rango entre **League of Legends (SoloQ)** y **Valorant (Competitivo)**.

## Características

- **Clasificación General Combinada**: Mide la subida neta desde el rango inicial (`1 división = 100 LP = 100 RR`), con opción de alternar entre **Suma LP + RR** y **Mejor Juego**.
- **Tablas individuales de League of Legends y Valorant**: Insignias vectoriales por liga, rango inicial, rango actual, pico alcanzado, campeón/agente principal, winrate y rachas.
- **Carrera de Escalada Interactiva**: Gráfica histórica comparativa de los 4 amigos con filtros por métrica (`PTS`, `LP`, `RR`) y aislamiento por jugador.
- **Modo Híbrido (Online en GitHub Pages + Servidor Node.js)**:
  - **En GitHub Pages (100% gratis online)**: Se despliega automáticamente con GitHub Actions y actualiza los rangos de Riot Games API cada 30 minutos usando **GitHub Secrets**.
  - **En Servidor Node.js (Local / Render / Railway)**: Ejecuta `npm start` para contar con edición persistente en tiempo real desde la interfaz web.

## Cómo verlo online en GitHub Pages y activar Riot API

1. Ve a **Settings → Pages** en tu repositorio de GitHub y en **Build and deployment → Source** selecciona **GitHub Actions**.
2. Para conectar la sincronización automática con Riot:
   - Ve a **Settings → Secrets and variables → Actions → New repository secret**.
   - Crea el secret `RIOT_API_KEY` con tu clave `RGAPI-...` de [developer.riotgames.com](https://developer.riotgames.com).
   - *(Opcional para Valorant)* Crea el secret `HENRIK_API_KEY` con tu clave gratuita `HDEV-...` para consultar rango y RR de Valorant automáticamente.
3. Para configurar los nombres, Riot IDs (`Nombre#TAG`) y rangos iniciales de los 4 amigos:
   - Puedes editarlos visualmente en la web (**Configurar → Los 4 Amigos**), pulsar **Exportar challenge.json** y guardar el archivo en `data/challenge.json` en el repositorio, o editar `data/challenge.json` directamente en GitHub.

## Ejecución local con servidor Node.js

```bash
npm install
npm start
```
