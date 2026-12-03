namespace Apex.Hrms.Application.Abstractions;

/// <summary>
/// Permanent storage of announcement files: the contract and key rules of <see cref="IEvidenceStorage"/>, in a folder of its own
/// (<c>Announcement:FileFolder</c>). The web API and the mobile API must point at the same folder.
/// </summary>
public interface IAnnouncementFileStorage : IEvidenceStorage;
