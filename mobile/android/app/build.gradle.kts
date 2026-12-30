import groovy.json.JsonSlurper
plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "ru.unagi.unagi_pilot"
    compileSdk = 37
    ndkVersion = flutter.ndkVersion

    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "ru.unagi.mobile.preview"
        manifestPlaceholders["appLabel"] = "Unagi Rolls"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = 26
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    val upload = file(System.getProperty("user.home") + "/.unagi/google-play-upload.json")
    if (upload.exists()) {
        signingConfigs.create("playUpload") {
            val config = JsonSlurper().parse(upload) as Map<*, *>
            storeFile = upload.resolveSibling("google-play-upload.p12")
            storeType = "PKCS12"
            storePassword = config["password"] as String
            keyAlias = config["alias"] as String
            keyPassword = storePassword
        }
    }
    buildTypes {
        debug { manifestPlaceholders["appLabel"] = "UNAGI Flutter" }
        maybeCreate("profile").apply {
            manifestPlaceholders["appLabel"] = "UNAGI Flutter"
            signingConfig = signingConfigs.getByName("debug")
            matchingFallbacks += listOf("debug","release")
        }
        release {
            signingConfig = signingConfigs.findByName("playUpload")
        }
    }
}
androidComponents {
    onVariants(selector().withBuildType("debug")) { it.applicationId.set("ru.unagi.unagi_pilot") }
    onVariants(selector().withBuildType("profile")) { it.applicationId.set("ru.unagi.unagi_pilot") }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
dependencies { coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.5") }
