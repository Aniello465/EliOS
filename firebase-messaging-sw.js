importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyAEDmpFW1RbPXFXBzlk5TaS1qWZK9_dJpg',
  authDomain: 'elios-21d44.firebaseapp.com',
  databaseURL: 'https://elios-21d44-default-rtdb.firebaseio.com',
  projectId: 'elios-21d44',
  storageBucket: 'elios-21d44.firebasestorage.app',
  messagingSenderId: '958345359849',
  appId: '1:958345359849:web:8eaf9779467dda7c781b78',
  measurementId: 'G-FR78Z138TD',
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const title = (payload && payload.notification && payload.notification.title) || 'EliOS';
  const body = (payload && payload.notification && payload.notification.body) || 'Tienes una actualización en EliOS.';
  self.registration.showNotification(title, {
    body,
    icon: './',
    tag: 'elios-push',
  });
});
