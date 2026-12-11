package app.galeria

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class MainActivity : ComponentActivity() {

    private lateinit var web: WebView
    private lateinit var updater: Updater
    private val io = Executors.newCachedThreadPool()
    private val ai = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private var pendingPermissionCb: Int? = null

    private val photoPermissions: Array<String> = when {
        Build.VERSION.SDK_INT >= 34 -> arrayOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
        Build.VERSION.SDK_INT >= 33 -> arrayOf(Manifest.permission.READ_MEDIA_IMAGES)
        else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
    }

    /** "all" = todas as fotos; "partial" = só as escolhidas (Android 14); "none" = sem acesso */
    private fun access(): String {
        fun has(p: String) = ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED
        val full = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_IMAGES else Manifest.permission.READ_EXTERNAL_STORAGE
        if (has(full)) return "all"
        if (Build.VERSION.SDK_INT >= 34 && has(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)) return "partial"
        return "none"
    }

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            val cb = pendingPermissionCb ?: return@registerForActivityResult
            pendingPermissionCb = null
            io.execute { sendList(cb) }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        updater = Updater(this)

        // Interface em https://appassets.androidplatform.net/assets/www/
        // Miniaturas em /thumb/<id> e foto grande em /img/<id>
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .addPathHandler("/thumb/", WebViewAssetLoader.PathHandler { p -> image(p, 360, 78) })
            .addPathHandler("/img/", WebViewAssetLoader.PathHandler { p -> image(p, 2048, 90) })
            .build()

        web = WebView(this)
        setContentView(web)
        web.setBackgroundColor(0xFF0E0F12.toInt())
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (u.host == "appassets.androidplatform.net") return false
                if (u.scheme == "http" || u.scheme == "https") {
                    try { startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) {}
                    return true
                }
                return false
            }
        }
        web.addJavascriptInterface(Bridge(), "FaixasNative")

        // Voltar: fecha o que estiver aberto (foto, painel, seleção); senão sai do app
        onBackPressedDispatcher.addCallback(this) {
            web.evaluateJavascript("window.__nativeBack ? window.__nativeBack() : false") { result ->
                if (result != "true") moveTaskToBack(true)
            }
        }

        web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
    }

    override fun onResume() {
        super.onResume()
        if (::updater.isInitialized && updater.waitingPermission) {
            if (updater.resumeIfAllowed()) js("window.__nativeEvent&&window.__nativeEvent('update',{state:'installing'})")
            else js("window.__nativeEvent&&window.__nativeEvent('update',{state:'denied'})")
        }
        // a pessoa pode ter mudado a permissão nas configurações
        if (::web.isInitialized) js("window.__nativeEvent&&window.__nativeEvent('resume',{access:'${access()}'})")
    }

    override fun onDestroy() {
        web.destroy()
        io.shutdown()
        ai.shutdown()
        super.onDestroy()
    }

    private fun js(code: String) {
        main.post { if (!isDestroyed) web.evaluateJavascript(code, null) }
    }

    private fun cbOk(cb: Int, json: String) = js("window.__nativeCb($cb, $json, null)")
    private fun cbErr(cb: Int, e: Throwable) = js("window.__nativeCb($cb, null, ${JSONObject.quote(e.message ?: "erro")})")

    private fun image(path: String, px: Int, quality: Int): WebResourceResponse {
        val id = path.trim('/').substringBefore('?').toLongOrNull()
        val bytes = id?.let { Media.jpeg(this, it, px, quality) }
        return if (bytes != null) {
            WebResourceResponse("image/jpeg", null, 200, "OK",
                mapOf("Cache-Control" to "max-age=604800"), ByteArrayInputStream(bytes))
        } else {
            WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
    }

    private fun sendList(cb: Int) {
        try {
            val a = access()
            val items = if (a == "none") JSONArray() else Media.list(this)
            cbOk(cb, JSONObject().put("access", a).put("items", items).toString())
        } catch (e: Exception) {
            cbErr(cb, e)
        }
    }

    /* ---------- Funções chamadas pela interface (JavaScript) ---------- */

    inner class Bridge {

        @JavascriptInterface
        fun access(): String = this@MainActivity.access()

        /** Lista as fotos; pede a permissão se ainda não tiver (ask = true). */
        @JavascriptInterface
        fun listPhotos(cb: Int, ask: Boolean) {
            if (ask && access() != "all") {
                main.post {
                    pendingPermissionCb = cb
                    permissionLauncher.launch(photoPermissions)
                }
            } else io.execute { sendList(cb) }
        }

        /** Abre a tela de permissões do app (quando a pessoa negou antes). */
        @JavascriptInterface
        fun openAppSettings() {
            main.post {
                startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
            }
        }

        /** IA no aparelho para um lote de fotos: [[id, 1 se print], ...] */
        @JavascriptInterface
        fun analyze(cb: Int, jobsJson: String) {
            ai.execute {
                try {
                    cbOk(cb, Analyzer.run(this@MainActivity, JSONArray(jobsJson)).toString())
                } catch (e: Throwable) {
                    cbErr(cb, e)
                }
            }
        }

        @JavascriptInterface
        fun share(id: String) {
            val n = id.toLongOrNull() ?: return
            main.post {
                try {
                    val send = Intent(Intent.ACTION_SEND).apply {
                        type = "image/*"
                        putExtra(Intent.EXTRA_STREAM, Media.uri(n))
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    startActivity(Intent.createChooser(send, "Compartilhar foto"))
                } catch (_: Exception) {}
            }
        }

        /** Abre a foto em outro app (editor, Google Fotos…) */
        @JavascriptInterface
        fun openWith(id: String) {
            val n = id.toLongOrNull() ?: return
            main.post {
                try {
                    val view = Intent(Intent.ACTION_VIEW).setDataAndType(Media.uri(n), "image/*")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    startActivity(Intent.createChooser(view, "Abrir com"))
                } catch (_: Exception) {}
            }
        }

        @JavascriptInterface
        fun http(id: Int, method: String, url: String, headersJson: String, body: String?) {
            io.execute {
                var status: Int
                var text: String
                try {
                    val conn = URL(url).openConnection() as HttpURLConnection
                    conn.requestMethod = method
                    conn.connectTimeout = 10_000
                    conn.readTimeout = 30_000
                    val headers = JSONObject(headersJson)
                    headers.keys().forEach { conn.setRequestProperty(it, headers.getString(it)) }
                    if (method == "POST" || method == "PUT") {
                        conn.doOutput = true
                        conn.outputStream.use { it.write((body ?: "").toByteArray(Charsets.UTF_8)) }
                    }
                    status = conn.responseCode
                    val stream = if (status >= 400) conn.errorStream else conn.inputStream
                    text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                    conn.disconnect()
                } catch (e: Exception) {
                    status = 0
                    text = e.message ?: "erro de rede"
                }
                js("window.__nativeResp($id, $status, ${JSONObject.quote(text)})")
            }
        }

        @JavascriptInterface
        fun appVersion(): String = updater.versionJson()

        @JavascriptInterface
        fun downloadUpdate(cb: Int, url: String) {
            io.execute {
                try {
                    updater.download(url) { done, total ->
                        js("window.__nativeEvent&&window.__nativeEvent('update',{state:'downloading',done:$done,total:$total})")
                    }
                    cbOk(cb, "true")
                } catch (e: Exception) {
                    cbErr(cb, e)
                }
            }
        }

        @JavascriptInterface
        fun installUpdate(cb: Int) {
            main.post {
                try {
                    val opened = updater.install()
                    cbOk(cb, if (opened) "'installing'" else "'permission'")
                } catch (e: Exception) {
                    cbErr(cb, e)
                }
            }
        }
    }
}
