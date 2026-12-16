# Aldilà — expérience narrative

Expérience web en 3D pour ordinateur et casque VR. La scène utilise Three.js et SparkJS.

## Lancer le projet

URL de l'expérience: https://leobadureau.github.io/sae501/

## Organisation

- `index.html` : écran d’accueil, éléments de l’interface et carte d’import.
- `css/styles.css` : règles globales et couche de rendu.
- `css/home.css` : écran d’accueil et choix de langue.
- `css/experience.css` : chargement, détection du marqueur et commandes XR.
- `js/home.js` : point d’entrée de l’accueil.
- `js/home/fog.js` et `js/home/language.js` : brume interactive et traductions.
- `js/main.js` : orchestration du chargement de scène, du rendu et des modes PC/AR.
- `js/scene.js` : caméra, renderer Three.js et limites de déplacement.
- `js/audio.js` : musique, ambiances et sons associés aux interactions.
- `js/interactions.js` : sélection des objets, contrôleurs XR et mains.
- `js/marker-detection.js` : caméra et détection de la carte `assets/images/Carte_Berger.jpg`.
- `js/model-materials.js` : matériaux, textures et lueur des modèles.
- `data/scene.json` : manifeste de scène, modèles, sons et transformations.
- `assets/` : images, modèles, sons et scène Gaussian splat.

## Évolution prévue

Je prévois de remplacer le système actuel de détection par AR.js NFT pour reconnaître la même carte (`Carte_Berger.jpg`) avant de lancer l'expérience immersive.

## Modes et commandes

- **PC** : lance directement l’expérience sur ordinateur.
- **VR** : active le mode caméra et attend la détection du marqueur avant l’entrée en AR.
