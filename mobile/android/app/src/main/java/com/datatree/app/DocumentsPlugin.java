package com.datatree.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;

// Storage Access Framework gives the app a grant only for the document chosen
// by the user. Keep network credentials and the download stream in the WebView.
@CapacitorPlugin(name = "DataTreeDocuments")
public class DocumentsPlugin extends Plugin {
    private OutputStream destination;
    private boolean choosing;

    @PluginMethod
    public synchronized void create(PluginCall call) {
        if (choosing || destination != null) {
            call.reject("Já existe um download em andamento.");
            return;
        }
        String fileName = call.getString("name", "DataTree");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/octet-stream")
            .putExtra(Intent.EXTRA_TITLE, fileName.replaceAll("[\\\\/\\p{Cntrl}]", "_"));
        choosing = true;
        try {
            startActivityForResult(call, intent, "selected");
        } catch (RuntimeException error) {
            choosing = false;
            call.reject("Seletor de documentos indisponível.");
        }
    }

    @ActivityCallback
    private synchronized void selected(PluginCall call, ActivityResult result) {
        choosing = false;
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            call.reject("Download cancelado.", "CANCEL");
            return;
        }
        try {
            if ("content".equals(uri.getScheme())) destination = getContext().getContentResolver().openOutputStream(uri, "w");
            if (destination == null) throw new IOException();
            call.resolve();
        } catch (IOException | RuntimeException error) {
            call.reject("Não foi possível abrir o destino selecionado.");
        }
    }

    @PluginMethod
    public synchronized void append(PluginCall call) {
        String chunk = call.getString("chunk", "");
        try {
            if (destination == null || chunk.length() > 65536) throw new IOException();
            destination.write(Base64.decode(chunk, Base64.NO_WRAP));
            call.resolve();
        } catch (IOException | RuntimeException error) {
            call.reject("Falha ao gravar. O arquivo pode estar incompleto.");
        }
    }

    @PluginMethod
    public synchronized void finish(PluginCall call) {
        try {
            close();
            call.resolve();
        } catch (IOException error) {
            call.reject("Falha ao fechar o documento.");
        }
    }

    private void close() throws IOException {
        OutputStream out = destination;
        destination = null;
        if (out != null) out.close();
    }

    @Override
    protected synchronized void handleOnDestroy() {
        try {
            close();
        } catch (IOException ignored) {
            // No bridge remains to receive the result.
        }
    }
}
