// web/src/mapa.ts
// Mapa interactivo (OpenStreetMap). Se carga solo al acercarse a la sección.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export function crearMapa(caja: HTMLElement) {
  const punto: L.LatLngTuple = [12.9236, -85.8389];
  const mapa = L.map(caja, { zoomControl: false, center: punto, zoom: 13, scrollWheelZoom: false, dragging: matchMedia('(hover: hover)').matches });
  L.control.zoom({ position: 'bottomleft', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(mapa);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(mapa);
  L.marker(punto, { icon: L.divIcon({ className: 'nido', iconSize: [30, 38], iconAnchor: [15, 34] }), title: 'San Ramón, Matagalpa', alt: 'San Ramón, Matagalpa' })
    .addTo(mapa).bindPopup('San Ramón, Matagalpa.<br>La granja está en la carretera a Yucul, 1 km al sur.');
}
