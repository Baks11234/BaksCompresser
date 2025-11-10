' VBScript launcher - runs Python script silently (no console window)
Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

' Get script directory
scriptPath = fso.GetParentFolderName(WScript.ScriptFullName)
exeScript = scriptPath & "\baks_open_silent.exe"
pyScript = scriptPath & "\baks_open_silent.py"
baksFile = WScript.Arguments(0)

' Try EXE first, fallback to Python
If fso.FileExists(exeScript) Then
    ' Run EXE silently
    WshShell.Run """" & exeScript & """ """ & baksFile & """", 0, False
ElseIf fso.FileExists(pyScript) Then
    ' Find Python executable (prefer pythonw for no console)
    pythonExe = "pythonw.exe"
    If Not fso.FileExists(pythonExe) Then
        pythonExe = "python.exe"
    End If
    ' Run Python script silently
    WshShell.Run """" & pythonExe & """ """ & pyScript & """ """ & baksFile & """", 0, False
End If

