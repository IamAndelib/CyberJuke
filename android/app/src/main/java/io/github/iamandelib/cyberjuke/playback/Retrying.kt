package io.github.iamandelib.cyberjuke.playback

import com.google.common.util.concurrent.FutureCallback
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import com.google.common.util.concurrent.SettableFuture

/**
 * What [load] gives; when it fails and [worthIt], it is asked again after each of [waitsMs] in turn ([later] runs a
 * task in that many ms), then the last failure stands. Pure (RetryingTest).
 */
internal fun <T : Any> retrying(
    waitsMs: List<Long>,
    later: (Long, () -> Unit) -> Unit,
    worthIt: (Throwable) -> Boolean,
    load: () -> ListenableFuture<T>,
): ListenableFuture<T> {
    val result = SettableFuture.create<T>()
    fun attempt(n: Int) {
        Futures.addCallback(
            load(),
            object : FutureCallback<T> {
                override fun onSuccess(value: T) {
                    result.set(value)
                }

                override fun onFailure(t: Throwable) {
                    val wait = waitsMs.getOrNull(n)
                    if (wait == null || !worthIt(t)) {
                        result.setException(t)
                    } else {
                        later(wait) { if (worthIt(t)) attempt(n + 1) else result.setException(t) }
                    }
                }
            },
            MoreExecutors.directExecutor(),
        )
    }
    attempt(0)
    return result
}
