import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';

/// Tela do site dentro do app. Uso: const BibliotecaWebView()
class BibliotecaWebView extends StatefulWidget {
  const BibliotecaWebView({super.key});

  @override
  State<BibliotecaWebView> createState() => _BibliotecaWebViewState();
}

class _BibliotecaWebViewState extends State<BibliotecaWebView> {
  // Com hífen: o mesmo nome do repositório e do "base" no vite.config.ts.
  static const url = 'https://88mvcodeup9.github.io/MV-Biblioteca/';
  InAppWebViewController? _controller;

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, result) async {
        if (didPop) return;
        if (await _controller?.canGoBack() ?? false) {
          await _controller!.goBack();
        } else {
          await SystemNavigator.pop();
        }
      },
      child: Scaffold(
        backgroundColor: const Color(0xFF0A0A0C),
        body: SafeArea(
          child: InAppWebView(
            initialUrlRequest: URLRequest(url: WebUri(url)),
            initialSettings: InAppWebViewSettings(
              applicationNameForUserAgent: 'MVBibliotecaApp/1.0',
              javaScriptEnabled: true,
              domStorageEnabled: true,
              databaseEnabled: true,
              cacheMode: CacheMode.LOAD_DEFAULT,
              transparentBackground: true,
            ),
            onWebViewCreated: (controller) => _controller = controller,
          ),
        ),
      ),
    );
  }
}
