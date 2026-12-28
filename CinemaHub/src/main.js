import { createApp } from 'vue'
import './style.css'
import 'bootstrap/dist/css/bootstrap.min.css'
import 'bootstrap/dist/js/bootstrap.bundle.min.js'
import App from './App.vue'
import router from './router'
import vue3GoogleLogin from "vue3-google-login"

const app = createApp(App)

app.use(vue3GoogleLogin, {
	clientId: import.meta.env.VITE_GOOGLE_CLIENT_ID || "",
})
app.use(router).mount('#app')
