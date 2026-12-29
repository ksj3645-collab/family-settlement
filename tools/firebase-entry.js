// vendor/firebase-13.4.0.js 를 만드는 원본. 앱이 쓰는 기능만 골라 담아 구글 서버에서 3개를 따로 받지 않게 함.
// Firebase 버전을 올리거나 family.js 에서 새 기능을 쓸 때만 다시 만듭니다(파일 이름의 버전, family.js·sw.js·index.html 의 주소도 같이 바꾸기).
//   npm i firebase@13.4.0 esbuild
//   npx esbuild tools/firebase-entry.js --bundle --minify --format=esm --target=es2020 --legal-comments=eof --outfile=vendor/firebase-13.4.0.js
export { initializeApp } from 'firebase/app';
export { initializeAuth, browserLocalPersistence, indexedDBLocalPersistence, signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'firebase/auth';
export { initializeFirestore, persistentLocalCache, collection, doc, getDoc, setDoc, addDoc, deleteDoc, onSnapshot } from 'firebase/firestore';
