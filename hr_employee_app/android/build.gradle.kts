allprojects {
    repositories {
        google()
        mavenCentral()
    }
}

val newBuildDir: Directory =
    rootProject.layout.buildDirectory
        .dir("../../build")
        .get()
rootProject.layout.buildDirectory.value(newBuildDir)

subprojects {
    val newSubprojectBuildDir: Directory = newBuildDir.dir(project.name)
    project.layout.buildDirectory.value(newSubprojectBuildDir)
}
// Some plugins pin an old compileSdk (file_picker 8.x: 34), but flutter_plugin_android_lifecycle needs 36 or later
// from everything that depends on it. Raise each Android library plugin to at least 36. This changes only the APIs it
// compiles against, not targetSdk or minSdk. Registered before the evaluationDependsOn block below, so it is in place
// before each plugin's build script runs, and it runs before AGP finalises the DSL.
subprojects {
    afterEvaluate {
        if (plugins.hasPlugin("com.android.library")) {
            val android = extensions.getByName("android")
            val current = android.withGroovyBuilder { getProperty("compileSdk") } as Int?
            if (current == null || current < 36) {
                android.withGroovyBuilder { setProperty("compileSdk", 36) }
            }
        }
    }
}
subprojects {
    project.evaluationDependsOn(":app")
}

tasks.register<Delete>("clean") {
    delete(rootProject.layout.buildDirectory)
}
