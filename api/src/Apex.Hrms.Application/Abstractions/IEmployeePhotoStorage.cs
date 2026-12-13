namespace Apex.Hrms.Application.Abstractions;

/// <summary>
/// Permanent storage of employee profile photos: the contract and key rules of <see cref="IEvidenceStorage"/>, in a folder of its own
/// (<c>Employee:PhotoFolder</c>). A photo is personal data. The web API and the mobile API must point at the same folder.
/// </summary>
public interface IEmployeePhotoStorage : IEvidenceStorage;
