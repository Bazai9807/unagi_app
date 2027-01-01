import groovy.json.JsonSlurper
plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val courier = providers.gradleProperty("target").orNull?.endsWith("main_courier.dart") == true
android {
    // The customer app does not request courier location permissions.
    buildFeatures { resValues = true }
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
        manifestPlaceholders["courierLocation"] = if (courier) "android.permission.ACCESS_FINE_LOCATION" else "android.permission.INTERNET"
        manifestPlaceholders["courierApproximate"] = if (courier) "android.permission.ACCESS_COARSE_LOCATION" else "android.permission.INTERNET"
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
        debug { manifestPlaceholders["appLabel"] = if (courier) "UNAGI Курьер" else "UNAGI Flutter" }
        maybeCreate("profile").apply {
            manifestPlaceholders["appLabel"] = "UNAGI Flutter"
            signingConfig = signingConfigs.getByName("debug")
            matchingFallbacks += listOf("debug","release")
        }
        release {
            if (courier) applicationIdSuffix = ".courier"
            signingConfig = signingConfigs.findByName("playUpload")
        }
    }
}
// Read the matching Firebase client for each application id, including the pilot.
val googleConfig = file("google-services.json")
androidComponents {
    onVariants(selector().withBuildType("debug")) { it.applicationId.set(if (courier) "ru.unagi.courier.preview" else "ru.unagi.unagi_pilot") }
    onVariants(selector().withBuildType("profile")) { it.applicationId.set(if (courier) "ru.unagi.courier.preview" else "ru.unagi.unagi_pilot") }
    if (!courier && googleConfig.exists()) {
        val config = JsonSlurper().parse(googleConfig) as Map<*, *>
        val project = config["project_info"] as Map<*, *>
        onVariants { variant ->
            val id = variant.applicationId.get()
            val client = (config["client"] as List<*>).filterIsInstance<Map<*, *>>().single {
                val info = it["client_info"] as Map<*, *>
                (info["android_client_info"] as Map<*, *>)["package_name"] == id
            }
            val apiKey = ((client["api_key"] as List<*>).first() as Map<*, *>)["current_key"]
            val appId = (client["client_info"] as Map<*, *>)["mobilesdk_app_id"]
            mapOf("google_app_id" to appId, "google_api_key" to apiKey,
                "gcm_defaultSenderId" to project["project_number"], "project_id" to project["project_id"]
            ).forEach { (name,value) ->
                variant.resValues.put(variant.makeResValueKey("string",name),
                    com.android.build.api.variant.ResValue(requireNotNull(value).toString()))
            }
        }
    }


}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.5")
    implementation("com.google.firebase:firebase-messaging:24.1.2")
}
