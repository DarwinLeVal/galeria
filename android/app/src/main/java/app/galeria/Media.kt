package app.galeria

import android.content.ContentUris
import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.provider.MediaStore
import android.util.Size
import org.json.JSONArray
import java.io.ByteArrayOutputStream

/** Lê as fotos do celular pelo MediaStore e gera miniaturas. */
object Media {

    fun uri(id: Long): Uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)

    /**
     * Lista compacta: cada foto vira [id, data(ms), pasta, nome, largura, altura].
     * Datas sem "data de captura" usam a data em que o arquivo chegou no celular.
     */
    fun list(ctx: Context): JSONArray {
        val out = JSONArray()
        val cols = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.DATE_TAKEN,
            MediaStore.Images.Media.DATE_ADDED,
            MediaStore.Images.Media.DATE_MODIFIED,
            MediaStore.Images.Media.RELATIVE_PATH,
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.WIDTH,
            MediaStore.Images.Media.HEIGHT
        )
        ctx.contentResolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cols, null, null,
            "${MediaStore.Images.Media.DATE_ADDED} DESC"
        )?.use { c ->
            val iId = c.getColumnIndexOrThrow(cols[0])
            val iTaken = c.getColumnIndexOrThrow(cols[1])
            val iAdded = c.getColumnIndexOrThrow(cols[2])
            val iMod = c.getColumnIndexOrThrow(cols[3])
            val iPath = c.getColumnIndexOrThrow(cols[4])
            val iName = c.getColumnIndexOrThrow(cols[5])
            val iW = c.getColumnIndexOrThrow(cols[6])
            val iH = c.getColumnIndexOrThrow(cols[7])
            while (c.moveToNext()) {
                var date = if (c.isNull(iTaken)) 0L else c.getLong(iTaken)
                if (date <= 0L) date = c.getLong(iAdded) * 1000L
                if (date <= 0L) date = c.getLong(iMod) * 1000L
                out.put(
                    JSONArray()
                        .put(c.getLong(iId))
                        .put(date)
                        .put(c.getString(iPath) ?: "")
                        .put(c.getString(iName) ?: "")
                        .put(c.getInt(iW))
                        .put(c.getInt(iH))
                )
            }
        }
        return out
    }

    fun bitmap(ctx: Context, id: Long, px: Int): Bitmap =
        ctx.contentResolver.loadThumbnail(uri(id), Size(px, px), null)

    fun jpeg(ctx: Context, id: Long, px: Int, quality: Int): ByteArray? = try {
        val bmp = bitmap(ctx, id, px)
        val bos = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.JPEG, quality, bos)
        bmp.recycle()
        bos.toByteArray()
    } catch (e: Exception) {
        null
    }
}
