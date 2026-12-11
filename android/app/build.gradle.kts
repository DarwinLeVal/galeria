plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// No GitHub Actions cada build ganha um número novo (permite instalar por cima da versão anterior)
val buildNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

android {
    namespace = "app.galeria"
    compileSdk = 34

    defaultConfig {
        applicationId = "app.galeria"
        minSdk = 29
        targetSdk = 34
        versionCode = buildNumber
        versionName = "0.1.$buildNumber"
        // só processadores de celulares atuais (64 bits): o APK fica bem menor
        ndk { abiFilters += listOf("arm64-v8a") }
    }

    // Chave fixa: todos os APKs saem com a mesma assinatura e atualizam um ao outro.
    signingConfigs {
        create("faixas") {
            storeFile = file("faixas.keystore")
            storePassword = "faixas-app"
            keyAlias = "faixas"
            keyPassword = "faixas-app"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("faixas")
        }
        debug {
            signingConfig = signingConfigs.getByName("faixas")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.2")
    implementation("androidx.webkit:webkit:1.11.0")
    // IA no próprio celular (sem internet): rostos e texto dos prints
    implementation("com.google.mlkit:face-detection:16.1.7")
    implementation("com.google.mlkit:text-recognition:16.0.1")
}

// A interface (pasta app/ na raiz do projeto) é copiada para dentro do APK.
val copyWeb by tasks.registering(Copy::class) {
    from(rootProject.file("../app"))
    into(layout.projectDirectory.dir("src/main/assets/www"))
}
tasks.named("preBuild") { dependsOn(copyWeb) }
