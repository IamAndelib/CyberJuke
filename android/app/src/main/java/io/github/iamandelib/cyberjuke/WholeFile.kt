package io.github.iamandelib.cyberjuke

import java.io.File
import java.io.FileOutputStream
import java.io.IOException

/** Where [writeWhole] writes first; one left behind is a save that was cut off. */
internal val File.unfinished: File get() = File("$path.tmp")

/**
 * Saves [bytes] as this file, whole or not at all: written beside it and synced to the disk, then
 * renamed over it in one step, as Android's AtomicFile does. Cut off anywhere (the app killed, the
 * battery empty, a full disk), what was there before stays. Unlike AtomicFile it throws when the
 * sync or the rename fails, so a save that didn't happen never looks like one. Not the main thread.
 */
@Throws(IOException::class)
internal fun File.writeWhole(bytes: ByteArray) {
    parentFile?.mkdirs()
    try {
        FileOutputStream(unfinished).use {
            it.write(bytes)
            it.fd.sync()
        }
        if (!unfinished.renameTo(this)) throw IOException("rename failed")
    } catch (e: IOException) {
        unfinished.delete()
        throw e
    }
}
