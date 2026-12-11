package app.galeria

import android.content.Context
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetectorOptions
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject

/**
 * IA do próprio celular (ML Kit, sem internet):
 * - fotos: quantos rostos e o tamanho do maior (para a faixa Pessoas)
 * - prints: o texto da tela (para separar conversas de promoções)
 */
object Analyzer {

    private val faces by lazy {
        FaceDetection.getClient(
            FaceDetectorOptions.Builder()
                .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_FAST)
                .setMinFaceSize(0.08f)
                .build()
        )
    }

    private val text by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

    /** jobs: [[id, 1 se for print], ...]. Devolve {id: {f, r} | {t}}. Rodar fora da thread principal. */
    fun run(ctx: Context, jobs: JSONArray): JSONObject {
        val res = JSONObject()
        for (i in 0 until jobs.length()) {
            val job = jobs.getJSONArray(i)
            val id = job.getLong(0)
            val isPrint = job.getInt(1) == 1
            val r = JSONObject()
            try {
                var bmp = Media.bitmap(ctx, id, if (isPrint) 1280 else 640)
                // miniaturas podem vir na memória de vídeo; a IA precisa da cópia comum
                if (bmp.config == android.graphics.Bitmap.Config.HARDWARE) {
                    val soft = bmp.copy(android.graphics.Bitmap.Config.ARGB_8888, false)
                    bmp.recycle(); bmp = soft
                }
                val img = InputImage.fromBitmap(bmp, 0)
                if (isPrint) {
                    val t = Tasks.await(text.process(img)).text
                    r.put("t", t.lowercase().replace(Regex("\\s+"), " ").take(800))
                } else {
                    val list = Tasks.await(faces.process(img))
                    val area = (bmp.width * bmp.height).toFloat().coerceAtLeast(1f)
                    var biggest = 0f
                    list.forEach { f ->
                        val a = f.boundingBox.width() * f.boundingBox.height() / area
                        if (a > biggest) biggest = a
                    }
                    r.put("f", list.size)
                    r.put("r", Math.round(biggest * 1000) / 1000.0)
                }
                bmp.recycle()
            } catch (e: Throwable) {
                r.put("e", 1)
            }
            res.put(id.toString(), r)
        }
        return res
    }
}
