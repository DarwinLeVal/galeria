package app.galeria

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Baixa o APK novo e abre o instalador do Android.
 * A assinatura é conferida pelo próprio Android: só instala por cima se for da mesma chave.
 */
class Updater(private val activity: Activity) {

    private val apk = File(File(activity.cacheDir, "updates"), "Faixas-update.apk")

    /** Instalação aguardando o usuário liberar "Instalar apps desconhecidos". */
    var waitingPermission = false
        private set

    fun versionJson(): String {
        val info = activity.packageManager.getPackageInfo(activity.packageName, 0)
        return """{"code":${info.longVersionCode},"name":"${info.versionName ?: ""}"}"""
    }

    /** Executar fora da thread principal. */
    fun download(url: String, progress: (done: Long, total: Long) -> Unit) {
        apk.parentFile?.mkdirs()
        val tmp = File(apk.parentFile, "download.tmp")
        var conn = URL(url).openConnection() as HttpURLConnection
        // O GitHub redireciona para outro domínio; segue até 5 vezes
        var hops = 0
        while (true) {
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 15_000
            conn.readTimeout = 60_000
            conn.setRequestProperty("User-Agent", "Faixas-Android")
            val code = conn.responseCode
            if (code in 300..399 && hops < 5) {
                val next = conn.getHeaderField("Location") ?: break
                conn.disconnect()
                conn = URL(URL(url), next).openConnection() as HttpURLConnection
                hops++
                continue
            }
            if (code != 200) throw IllegalStateException("HTTP $code")
            break
        }
        val total = conn.contentLengthLong
        conn.inputStream.use { input ->
            tmp.outputStream().use { out ->
                val buf = ByteArray(64 * 1024)
                var done = 0L
                var lastReport = 0L
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    done += n
                    if (done - lastReport > 256 * 1024) { progress(done, total); lastReport = done }
                }
                progress(done, total)
            }
        }
        conn.disconnect()
        if (total > 0 && tmp.length() != total) throw IllegalStateException("download incompleto")
        apk.delete()
        if (!tmp.renameTo(apk)) throw IllegalStateException("não consegui salvar o arquivo")
    }

    /** true = instalador aberto; false = foi pedir permissão (tentar de novo ao voltar). */
    fun install(): Boolean {
        if (!activity.packageManager.canRequestPackageInstalls()) {
            waitingPermission = true
            activity.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))
            )
            return false
        }
        waitingPermission = false
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.updates", apk)
        activity.startActivity(
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        )
        return true
    }

    /** Chamado no onResume: se o usuário acabou de liberar a permissão, segue com a instalação. */
    fun resumeIfAllowed(): Boolean {
        if (waitingPermission && activity.packageManager.canRequestPackageInstalls() && apk.exists()) {
            install()
            return true
        }
        return false
    }
}
