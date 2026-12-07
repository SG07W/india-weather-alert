// 1. Initialize map centered on India (Dark Mode enabled by default)
const map = L.map('map').setView([22.5937, 78.9629], 5);
document.getElementById('map').classList.add('dark-map-tiles');

const baseTiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 18,
  attribution: '&copy; OpenStreetMap contributors | Weather data by <a href="https://www.rainviewer.com/" target="_blank">RainViewer</a>'
}).addTo(map);

// Layer groups for toggling
const alertsLayer = L.layerGroup().addTo(map);
const layerControl = L.control.layers(null, { 'Disaster Alerts': alertsLayer }, { collapsed: false }).addTo(map);

// Toggle Dark / Light Map tiles
const themeBtn = document.getElementById('theme-toggle');
themeBtn.addEventListener('click', () => {
  const mapEl = document.getElementById('map');
  mapEl.classList.toggle('dark-map-tiles');
  themeBtn.textContent = mapEl.classList.contains('dark-map-tiles') ? 'Light Map' : 'Dark Map';
});

// 2. Load Live Rain Radar from RainViewer API (free, no key needed)
async function loadRainRadar() {
  try {
    const res = await fetch('https://api.rainviewer.com/public/weather-maps.json');
    const data = await res.json();
    const pastFrames = data.radar && data.radar.past;

    if (pastFrames && pastFrames.length > 0) {
      const latestFrame = pastFrames[pastFrames.length - 1];
      const radarUrl = `${data.host}${latestFrame.path}/256/{z}/{x}/{y}/2/1_1.png`;

      const rainLayer = L.tileLayer(radarUrl, {
        opacity: 0.6,
        maxNativeZoom: 7,
        maxZoom: 18
      });

      rainLayer.addTo(map);
      layerControl.addOverlay(rainLayer, 'Live Rain Radar');
    }
  } catch (err) {
    console.error('RainViewer load failed:', err);
  }
}

function getColor(severity) {
  if (severity === 'Red') return '#ef4444';    // Danger
  if (severity === 'Yellow') return '#eab308'; // Slight Warning
  return '#22c55e';                            // Normal (Green)
}

// 3. Render alerts from MongoDB (Open-Meteo + GDACS + Admin Drills)
function renderAlerts(alerts) {
  const listEl = document.getElementById('alert-list');
  listEl.innerHTML = '';
  alertsLayer.clearLayers();

  alerts.forEach((alert) => {
    const color = getColor(alert.severity);

    L.circle([alert.lat, alert.lng], {
      color: color,
      fillColor: color,
      fillOpacity: 0.25,
      radius: alert.radiusKm * 1000
    }).addTo(alertsLayer);

    const marker = L.marker([alert.lat, alert.lng]).addTo(alertsLayer);
    marker.bindPopup(`
      <strong>${alert.title}</strong><br/>
      <b>Source:</b> ${alert.source}<br/>
      <b>Type:</b> ${alert.type} (${alert.severity})<br/>
      <b>Area:</b> ${alert.location}<br/>
      <p style="margin-top:5px;">${alert.description}</p>
    `);

    const card = document.createElement('div');
    card.className = 'alert-card';
    card.innerHTML = `
      <div class="d-flex justify-content-between align-items-center mb-1">
        <strong>${alert.type}</strong>
        <span class="badge" style="background:${color}; color:#000;">${alert.severity}</span>
      </div>
      <div class="small text-light">${alert.location}</div>
      <div class="small text-secondary mt-1">${alert.description}</div>
    `;

    card.addEventListener('click', () => {
      map.setView([alert.lat, alert.lng], 7);
      marker.openPopup();
    });

    listEl.appendChild(card);
  });
}

async function loadAlerts() {
  try {
    const res = await fetch('/api/alerts');
    const alerts = await res.json();
    localStorage.setItem('cached_alerts', JSON.stringify(alerts));
    renderAlerts(alerts);
  } catch (err) {
    const saved = localStorage.getItem('cached_alerts');
    if (saved) renderAlerts(JSON.parse(saved));
  }
}

loadRainRadar();
loadAlerts();
// 4. Helper: Fetch live weather for ANY coordinates and show popup on map
async function showLiveWeatherPopup(lat, lng, label) {
  const popup = L.popup()
    .setLatLng([lat, lng])
    .setContent(`<strong>${label}</strong><br/>Fetching live weather...`)
    .openOn(map);

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,wind_speed_10m,rain,relative_humidity_2m`;
    const res = await fetch(url);
    const data = await res.json();

    if (!data.current) {
      popup.setContent(`<strong>${label}</strong><br/>Weather data unavailable.`);
      return;
    }

    const { temperature_2m, wind_speed_10m, rain, relative_humidity_2m } = data.current;

    popup.setContent(`
      <strong>${label}</strong><br/>
      <b>Temp:</b> ${temperature_2m}°C<br/>
      <b>Wind:</b> ${wind_speed_10m} km/h<br/>
      <b>Rain:</b> ${rain} mm<br/>
      <b>Humidity:</b> ${relative_humidity_2m}%<br/>
      <small class="text-muted">Coords: ${lat.toFixed(3)}, ${lng.toFixed(3)}</small>
    `);
  } catch (err) {
    popup.setContent(`<strong>${label}</strong><br/>Offline or failed to fetch weather.`);
  }
}

// 5. Click anywhere on the map to get live weather at that exact spot
map.on('click', (e) => {
  const { lat, lng } = e.latlng;
  showLiveWeatherPopup(lat, lng, 'Selected Location');
});

// 6. Search any Indian city using Open-Meteo Geocoding API
document.getElementById('city-search-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const query = document.getElementById('city-search-input').value.trim();
  const statusEl = document.getElementById('search-status');
  if (!query) return;

  statusEl.textContent = 'Searching...';

  try {
    const res = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&countryCode=IN`
    );
    const data = await res.json();

    if (!data.results || data.results.length === 0) {
      statusEl.textContent = `No Indian city found for "${query}".`;
      return;
    }

    const place = data.results[0];
    const label = place.admin1 ? `${place.name}, ${place.admin1}` : place.name;

    statusEl.textContent = '';
    map.setView([place.latitude, place.longitude], 9);
    showLiveWeatherPopup(place.latitude, place.longitude, label);
  } catch (err) {
    statusEl.textContent = 'Search failed (check internet connection).';
  }
});