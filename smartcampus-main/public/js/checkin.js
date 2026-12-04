// SMARTC-21 : page ouverte en scannant le QR code de la salle
const zoneMessage = document.getElementById('message');
const CLE = 'smartcampus_checkin_en_attente';
const code = new URLSearchParams(window.location.search).get('code') || sessionStorage.getItem(CLE);

(async () => {
  if (!code) {
    document.body.hidden = false;
    zoneMessage.textContent = 'QR code invalide.';
    return;
  }
  // Pas encore connecté : on garde le code et on revient ici après la connexion
  if (!getToken()) {
    sessionStorage.setItem(CLE, code);
    window.location.replace('/login.html');
    return;
  }
  sessionStorage.removeItem(CLE);
  window.history.replaceState(null, '', '/checkin.html');
  try {
    await pageProtegee();
    const { message } = await api('/api/reservations-salles/checkin', { method: 'POST', body: JSON.stringify({ code }) });
    zoneMessage.textContent = message;
    zoneMessage.className = 'succes';
  } catch (err) {
    zoneMessage.textContent = err.message;
    zoneMessage.className = 'erreur';
  }
})();
