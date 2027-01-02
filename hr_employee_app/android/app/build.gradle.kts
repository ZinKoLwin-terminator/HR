import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Release signing: android/key.properties (git-ignored; CI writes it from secrets) with storeFile, storePassword, keyAlias,
// keyPassword. Without it the release build falls back to the debug key, so local `flutter run --release` still works.
val keystoreProperties = Properties().apply {
    val file = rootProject.file("key.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
val hasReleaseKey = keystoreProperties.getProperty("storeFile") != null

// Push notifications: android/app/google-services.json (git-ignored; CI writes it from a secret). Without it the app is
// built without push. The suffixed test build has no Firebase app of its own.
if (file("google-services.json").exists() && System.getenv("HRMS_APP_ID_SUFFIX") == null) {
    apply(plugin = "com.google.gms.google-services")
}

android {
    namespace = "com.example.hr_employee_app"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // Registered in Firebase (project apex-hrms-9862d) for App Distribution. The Kotlin namespace above is separate.
        // UAT and local builds keep this id (Firebase app). The production APK workflow sets HRMS_APPLICATION_ID=com.apexcore.hr.
        applicationId = providers.environmentVariable("HRMS_APPLICATION_ID").orNull ?: "com.apexcore.hr_employee_app"
        // Only tool/run-leaver-test.sh sets this, to install its test build beside the app instead of over it.
        // Upper case: Flutter on Windows passes the names of environment variables on in upper case.
        applicationIdSuffix = providers.environmentVariable("HRMS_APP_ID_SUFFIX").orNull
        // Launcher name: CI sets HRMS_APP_LABEL ("Apex HRMS UAT") so UAT and production builds can sit side by side.
        manifestPlaceholders["appLabel"] = providers.environmentVariable("HRMS_APP_LABEL").orNull ?: "Apex HRMS"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (hasReleaseKey) {
            create("release") {
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName(if (hasReleaseKey) "release" else "debug")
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
